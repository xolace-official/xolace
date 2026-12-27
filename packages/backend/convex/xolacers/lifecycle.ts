import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { requireAdult } from "../age/gate";
import {
	endConversation,
	restConversation,
	wakeConversation,
} from "../chat/core/lifecycle";
import { addEvent } from "../chat/core/timeline";
import { chatNotFound, requireMembership } from "../chat/live";
import { requireResting } from "../chat/policy";
import { declineCooldownUntil, isBlocked } from "../lib/conversationGating";
import { hasPremium } from "../lib/premium";
import { ERROR_CODES } from "../lib/shared";
import { declineWaiting } from "./answer";
import { openLimitReached } from "./limits";
import { getXolacerProfileByProfileId, xolacerAvailable } from "./read";
import { canBeAnswered, isXolacerNow, NOT_ASKED, refusal } from "./standing";

/**
 * Resting, picking back up and ending a Xolacer chat (`docs/plan/chat-v1.md` §6). Each moves the
 * pair's own row and the conversation in the core together, and says so in the timeline. Done
 * twice, the second does nothing.
 */

type Row = Doc<"xolacer_conversations">;
type ProfileId = Id<"emotional_profiles">;
type ConversationId = Id<"chat_conversations">;

const args = {
	/** Who the phone did it as (`requireChat`). */
	clerkUserId: v.optional(v.string()),
	conversationId: v.id("chat_conversations"),
};

/** What a build that doesn't know the event shows for it. */
const SAID = {
	ended: "This chat has ended",
	picked_back_up: "This chat was picked back up",
	rested: "This chat is resting",
} as const;

const say = (
	ctx: MutationCtx,
	conversationId: ConversationId,
	kind: keyof typeof SAID,
	now: number,
	actorProfileId?: ProfileId
) =>
	addEvent(ctx, {
		conversationId,
		event: { actorProfileId, kind },
		fallbackText: SAID[kind],
		now,
	});

export const rowOf = (
	ctx: QueryCtx,
	conversationId: ConversationId
): Promise<Row | null> =>
	ctx.db
		.query("xolacer_conversations")
		.withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
		.unique();

/** Rests an open chat. With no `by`, it had gone quiet. */
export async function restChat(
	ctx: MutationCtx,
	row: Row,
	conversationId: ConversationId,
	{ by, now }: { by?: ProfileId; now: number }
) {
	await ctx.db.patch("xolacer_conversations", row._id, {
		restingReason: by ? "manual" : "quiet",
		status: "resting",
	});
	await restConversation(ctx, conversationId);
	await say(ctx, conversationId, "rested", now, by);
}

const over = () => refusal(ERROR_CODES.chatEnded, "This chat has ended.");

/** The caller's chat, where they are its Xolacer. */
async function requireXolacers(
	ctx: MutationCtx,
	conversationId: ConversationId,
	clerkUserId?: string
) {
	const { membership, profile } = await requireMembership(
		ctx,
		conversationId,
		clerkUserId
	);
	const row = await rowOf(ctx, conversationId);
	if (!row) {
		throw chatNotFound();
	}
	if (row.xolacerProfileId !== profile._id) {
		throw refusal(
			ERROR_CODES.chatOnlyXolacer,
			"Only the Xolacer in this chat can do that"
		);
	}
	return { by: profile._id, row, status: membership.conversation.status };
}

/**
 * The Xolacer lets the chat rest: both can read it, and neither can write until one of them picks
 * it back up. A request waiting in one that rests already is answered with a no.
 */
export const rest = mutation({
	args,
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { by, row, status } = await requireXolacers(
			ctx,
			conversationId,
			clerkUserId
		);
		if (status === "closed" || isBlocked(row.closedReason)) {
			throw over();
		}
		if (status !== "resting") {
			await restChat(ctx, row, conversationId, { by, now: Date.now() });
		} else if (row.status === "requested") {
			await declineWaiting(ctx, row);
		}
		return null;
	},
	returns: v.null(),
});

/** The Xolacer leaves the chat, for good: both can still read it, and it is never opened again. */
export const end = mutation({
	args,
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { by, row, status } = await requireXolacers(
			ctx,
			conversationId,
			clerkUserId
		);
		if (status === "closed") {
			return null;
		}
		const now = Date.now();
		await ctx.db.patch("xolacer_conversations", row._id, {
			// A block on Stream closed the row alone, and must stay one.
			closedReason: isBlocked(row.closedReason) ? "blocked" : "xolacer_left",
			requestExpiresAt: undefined,
			restingReason: undefined,
			status: "closed",
		});
		await endConversation(ctx, conversationId, now);
		await say(ctx, conversationId, "ended", now, by);
		return null;
	},
	returns: v.null(),
});

/** What a pick-up refused on a limit says, to the one who has that many and to the other. */
const LIMIT = {
	seeker: {
		code: ERROR_CODES.chatSeekerLimit,
		yours: (max: number) =>
			`You have ${max} chats open. When one of them rests or ends, you can pick this one back up.`,
	},
	xolacer: {
		code: ERROR_CODES.chatXolacerFull,
		yours: (max: number) =>
			`You have ${max} chats open. Let one of them rest, then pick this one back up.`,
	},
} as const;
const THEIR_LIMIT =
	"They have as many chats open as they can right now. You can try again later.";

/** Refuses what a seeker couldn't ask for either, in the same words and order as `request`. */
async function requireTaking(ctx: QueryCtx, row: Row, now: number) {
	const xolacer = await getXolacerProfileByProfileId(ctx, row.xolacerProfileId);
	if (
		!(
			(await isXolacerNow(ctx, row.xolacerProfileId)) &&
			// Full is `requireSlots`'s to say.
			xolacerAvailable(xolacer, 0) &&
			(await canBeAnswered(ctx, row))
		)
	) {
		throw refusal(...NOT_ASKED.not_taking);
	}
	const until = declineCooldownUntil(row, now);
	if (until !== undefined) {
		throw refusal(...NOT_ASKED.cooldown, { until });
	}
}

/** Room for one more open chat on both sides, counted now: the caller's own side first. */
async function requireSlots(
	ctx: QueryCtx,
	row: Row,
	profile: Doc<"emotional_profiles">
) {
	const seeker = { party: "seeker", profileId: row.userProfileId } as const;
	const xolacer = {
		party: "xolacer",
		profileId: row.xolacerProfileId,
	} as const;
	const isSeeker = seeker.profileId === profile._id;
	for (const side of isSeeker ? [seeker, xolacer] : [xolacer, seeker]) {
		const max = await openLimitReached(ctx, side.party, side.profileId);
		if (max === null) {
			continue;
		}
		const { code, yours } = LIMIT[side.party];
		if (side.profileId !== profile._id) {
			throw refusal(code, THEIR_LIMIT);
		}
		throw refusal(
			code,
			yours(max),
			// What Plus could one day change is only their own number of chats.
			isSeeker ? { hasPlus: await hasPremium(ctx, profile) } : {}
		);
	}
}

/**
 * Either of the two opens a resting chat again. A request waiting there is answered by it. A
 * refusal on a limit is `xolacer_full` or `seeker_limit`, whoever asked.
 */
export const pickBackUp = mutation({
	args,
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { membership, profile, user } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		const row = await rowOf(ctx, conversationId);
		if (!row) {
			throw chatNotFound();
		}
		const now = Date.now();
		if (!(await requireResting(ctx, membership, now))) {
			return null;
		}
		const isSeeker = row.userProfileId === profile._id;
		await requireAdult(ctx, { profile, user }, isSeeker ? "ask" : "allow", now);
		if (isSeeker) {
			await requireTaking(ctx, row, now);
		} else if (!(user.isXolacer && (await canBeAnswered(ctx, row)))) {
			throw refusal(
				ERROR_CODES.chatNotTaking,
				"This chat can't be picked back up now"
			);
		}
		await requireSlots(ctx, row, profile);
		await ctx.db.patch("xolacer_conversations", row._id, {
			closedReason: undefined,
			// The wait was for this Xolacer's yes, or it is over.
			declinedAt: undefined,
			requestExpiresAt: undefined,
			restingReason: undefined,
			status: "open",
		});
		await wakeConversation(ctx, conversationId);
		await say(ctx, conversationId, "picked_back_up", now, profile._id);
		return null;
	},
	returns: v.null(),
});
