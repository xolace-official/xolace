import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { requireAdult } from "../age/gate";
import { endConversation } from "../chat/core/lifecycle";
import { chatNotFound, requireMembership } from "../chat/live";
import { sanctionOn } from "../chat/moderation/restrictions";
import { requireResting } from "../chat/policy";
import {
	declineCooldownUntil,
	isBlocked,
	requestLapsed,
} from "../lib/conversationGating";
import { hasPremium } from "../lib/premium";
import { ERROR_CODES } from "../lib/shared";
import { declineWaiting } from "./answer";
import { lapseWaiting } from "./expiry";
import { openLimitReached } from "./limits";
import { blockPair, refuseWaiting, restChat, say, wakeChat } from "./moves";
import {
	blockedOnStream,
	getXolacerProfileByProfileId,
	otherIn,
	rowOf,
	xolacerAvailable,
} from "./read";
import { canStillTalk, isXolacerNow, NOT_ASKED, refusal } from "./standing";

/**
 * Resting, picking back up, ending and blocking in a Xolacer chat (`docs/plan/chat-v1.md` §5.1,
 * §6). Each moves the pair's own row and the conversation in the core together (`moves.ts`), and
 * says so in the timeline. Done twice, the second does nothing, unless the two had come to
 * disagree.
 */

type Row = Doc<"xolacer_conversations">;
type ConversationId = Id<"chat_conversations">;

const args = {
	/** Who the phone did it as (`requireChat`). */
	clerkUserId: v.optional(v.string()),
	conversationId: v.id("chat_conversations"),
};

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
 * it back up. A request waiting in it is answered with a no, unless its time is already up.
 */
export const rest = mutation({
	args,
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { by, row, status } = await requireXolacers(
			ctx,
			conversationId,
			clerkUserId
		);
		if (status === "closed" || (await blockedOnStream(ctx, conversationId))) {
			throw over();
		}
		const now = Date.now();
		if (row.status === "requested") {
			await (requestLapsed(row, now) ? lapseWaiting : declineWaiting)(ctx, row);
		} else if (!(status === "resting" && row.status === "resting")) {
			await restChat(ctx, row, { by, now });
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
		const isOver = status === "closed";
		// A request can wait in one that ended. It is answered as one.
		if (isOver && (row.status === "closed" || row.status === "requested")) {
			return null;
		}
		await ctx.db.patch("xolacer_conversations", row._id, {
			// A block on Stream closed the row alone, and must stay one.
			closedReason: isBlocked(row.closedReason) ? "blocked" : "xolacer_left",
			requestExpiresAt: undefined,
			restingReason: undefined,
			status: "closed",
			...(await refuseWaiting(ctx, row)),
		});
		if (!isOver) {
			const now = Date.now();
			await endConversation(ctx, conversationId, now);
			// To both it ended already.
			if (!(await blockedOnStream(ctx, conversationId))) {
				await say(ctx, conversationId, "ended", { by, now });
			}
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Either of the two blocks the other, wherever the chat stands (`blockPair`). Nothing Xolace
 * holds against a person, and no age or approval, keeps them from protecting themself.
 */
export const block = mutation({
	args,
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { profile } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId,
			{ banned: true }
		);
		const row = await rowOf(ctx, conversationId);
		if (!row) {
			throw chatNotFound();
		}
		await blockPair(ctx, {
			blocked: otherIn(row, profile._id),
			blocker: profile._id,
			now: Date.now(),
		});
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
			// Full is `requireSlots`'s to say, and so is restricted.
			xolacerAvailable(xolacer, 0) &&
			(await canStillTalk(ctx, row))
		)
	) {
		throw refusal(...NOT_ASKED.not_taking);
	}
	const until = declineCooldownUntil(row, now);
	if (until !== undefined) {
		throw refusal(...NOT_ASKED.cooldown, { until });
	}
}

/**
 * Room for one more open chat on both sides, counted now: the caller's own side first. A restricted
 * Xolacer has none, as their page says, or the two together would tell of it.
 */
async function requireSlots(
	ctx: QueryCtx,
	row: Row,
	{ now, profile }: { now: number; profile: Doc<"emotional_profiles"> }
) {
	const seeker = { party: "seeker", profileId: row.userProfileId } as const;
	const xolacer = {
		party: "xolacer",
		profileId: row.xolacerProfileId,
	} as const;
	const isSeeker = seeker.profileId === profile._id;
	for (const side of isSeeker ? [seeker, xolacer] : [xolacer, seeker]) {
		const max = await openLimitReached(ctx, side.party, side.profileId);
		const { code, yours } = LIMIT[side.party];
		if (side.profileId !== profile._id) {
			if (
				max !== null ||
				(isSeeker && (await sanctionOn(ctx, side.profileId, now)))
			) {
				throw refusal(code, THEIR_LIMIT);
			}
			continue;
		}
		if (max === null) {
			continue;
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
		const isResting = await requireResting(ctx, membership, now);
		if (!isResting && row.status === "open") {
			return null;
		}
		const isSeeker = row.userProfileId === profile._id;
		await requireAdult(ctx, { profile, user }, isSeeker ? "ask" : "allow", now);
		if (isSeeker) {
			await requireTaking(ctx, row, now);
		} else if (!(user.isXolacer && (await canStillTalk(ctx, row)))) {
			throw refusal(
				ERROR_CODES.chatNotTaking,
				"This chat can't be picked back up now"
			);
		}
		if (row.status === "open") {
			// It would count against itself.
			await ctx.db.patch("xolacer_conversations", row._id, {
				status: "resting",
			});
		}
		await requireSlots(ctx, row, { now, profile });
		await wakeChat(ctx, row, { by: profile._id, now });
		return null;
	},
	returns: v.null(),
});
