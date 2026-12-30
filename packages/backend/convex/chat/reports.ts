import { type Infer, type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { captureXolacerChat } from "../xolacers/analytics";
import { blockPair } from "../xolacers/moves";
import {
	lastLiftedAt,
	pauseIfReported,
	seekerCounted,
} from "../xolacers/pause";
import { rowOf } from "../xolacers/read";
import { hasBlocked, takenByBlock } from "./core/blocks";
import {
	counterpartOf,
	type Membership,
	membershipOf,
} from "./core/conversations";
import { latestMessage, othersMessage } from "./core/evidence";
import { HELD_FOR_MS } from "./core/removedText";
import { countReport, countWorry, reportText, requireShortKey } from "./limits";
import {
	chatNotFound,
	messageNotHeld,
	messageUnavailable,
	requireChat,
} from "./live";
import {
	isWorryDue,
	openReport,
	openReportOf,
	reportSentAs,
	tellOfWorry,
} from "./moderation/reports";
import { canBeShown } from "./moderation/snapshots";
import { memberReasonValidator } from "./moderation/validators";

/** A report by one of the two in a chat, about the other (`docs/plan/chat-v1.md` §5.4). */

/** What every report says, whatever it is about. */
export const saidArgs = {
	/** Blocks them too, with the report or not at all. */
	alsoBlock: v.boolean(),
	/** Who the phone reported as (`requireChat`). */
	clerkUserId: v.optional(v.string()),
	/** The phone's key for this one: sent again, it is the same report. */
	clientId: v.string(),
	/** For `something_else`, which needs it. With another reason it isn't kept. */
	otherText: v.optional(v.string()),
	reason: memberReasonValidator,
};
/** Whether the caller has blocked them, by this or before: a phone can lose the answer that did. */
export const filedValidator = v.object({ blocked: v.boolean() });
export type Filed = Infer<typeof filedValidator>;

const personArgs = { ...saidArgs, conversationId: v.id("chat_conversations") };
const itemArgs = { ...personArgs, itemId: v.id("chat_items") };

/** Who is reported, and what of: a message, a chat with them, or their page. */
interface About {
	/** The message it is about, or the chat's latest. */
	anchor?: Doc<"chat_items"> | null;
	conversationId?: Id<"chat_conversations">;
	itemId?: Id<"chat_items">;
	other: Pick<Doc<"chat_members">, "profileId" | "role">;
	page?: Doc<"moderation_snapshots">["page"];
}

/**
 * Keeps what was reported before anything it leads to can change it, and tells the other person
 * nothing. `find` says what the caller may report, and refuses the rest.
 */
export async function fileReport(
	ctx: MutationCtx,
	{ alsoBlock, clerkUserId, clientId, ...said }: ObjectType<typeof saidArgs>,
	find: (callerId: Id<"emotional_profiles">, now: number) => Promise<About>
): Promise<Filed> {
	requireShortKey(clientId);
	const { profile } = await requireChat(ctx, clerkUserId, { banned: true });
	const { reason } = said;
	const key = {
		clientId,
		otherText: reportText(said),
		reason,
		reporterProfileId: profile._id,
	};
	const now = Date.now();
	const block = async (them: Id<"emotional_profiles">) => {
		if (alsoBlock) {
			await blockPair(ctx, { blocked: them, blocker: profile._id, now });
		}
		return { blocked: await hasBlocked(ctx, profile._id, them) };
	};
	// First, or a phone that lost the answer could be told that the chat isn't there.
	const sent = await reportSentAs(ctx, key);
	if (sent) {
		return await block(sent.subjectProfileId);
	}
	const { anchor, conversationId, itemId, other, page } = await find(
		profile._id,
		now
	);
	if (reason === "outside_role" && other.role !== "xolacer") {
		throw new Error("Only a Xolacer has a role to act outside");
	}
	const report = {
		...key,
		conversationId,
		itemId,
		latestItemId: itemId ? undefined : anchor?._id,
		priority: other.role === "xolacer" ? "xolacer" : "normal",
		source: "member",
		subjectProfileId: other.profileId,
	} as const;
	const isWorry = reason === "safety_concern";
	const isDue = isWorry && (await isWorryDue(ctx, report, now));
	const evidence = { anchor, now, page };
	const countedFrom = await seekerCounted(ctx, report);
	// One that staff lifted a pause over no longer counts, so saying it again has to be a new one.
	const after = countedFrom && (await lastLiftedAt(ctx, other.profileId));
	let reportId = (await openReportOf(ctx, report, after))?._id;
	if (!reportId) {
		const isShown = await hasRoom(ctx, profile._id, { isDue, isWorry });
		reportId = await openReport(
			ctx,
			{ ...report, countedFrom },
			isShown ? evidence : null,
			now
		);
		if (!isWorry) {
			// A crisis, in any form, sends no event.
			await captureXolacerChat(ctx, "chat_report_submitted", profile._id, {
				also_block: alsoBlock,
				reason,
			});
		}
		if (countedFrom) {
			await pauseIfReported(ctx, other.profileId, now);
		}
	}
	if (isDue) {
		await tellOfWorry(ctx, { ...report, _id: reportId }, evidence);
	}
	return await block(other.profileId);
}

/**
 * Whether there is room for the evidence. Without it a report is refused, but never a worry about
 * someone's safety: past its own limit it is kept with none, once staff were told of that person
 * within the day.
 */
async function hasRoom(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	{ isDue, isWorry }: { isDue: boolean; isWorry: boolean }
): Promise<boolean> {
	if (isWorry) {
		return (await countWorry(ctx, profileId)) || isDue;
	}
	await countReport(ctx, profileId);
	return true;
}

/** Of a message: the other person's, and still held if it was removed. */
async function reportedMessage(
	ctx: MutationCtx,
	membership: Membership,
	itemId: Id<"chat_items">,
	now: number
): Promise<Doc<"chat_items">> {
	const item = await othersMessage(ctx, membership, itemId);
	if (!item) {
		throw messageUnavailable();
	}
	if (!(await canBeShown(ctx, item, now))) {
		throw messageNotHeld();
	}
	return item;
}

/** Their account was deleted so long ago that what they said is held only for a report or a restriction. */
async function isLongGone(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	{ profileId }: Doc<"chat_members">,
	now: number
): Promise<boolean> {
	const row = await rowOf(ctx, conversationId);
	const deletedAt =
		row?.userProfileId === profileId
			? row.userDeletedAt
			: row?.xolacerDeletedAt;
	return deletedAt !== undefined && deletedAt + HELD_FOR_MS <= now;
}

/**
 * In any chat the caller can read, whatever stops them writing there, and in one the other's block
 * took from them: nothing was written there since, so it keeps what they read.
 */
export const file = internalMutation({
	args: { ...personArgs, itemId: v.optional(v.id("chat_items")) },
	handler: async (ctx, { conversationId, itemId, ...said }) =>
		await fileReport(ctx, said, async (callerId, now) => {
			const membership =
				(await membershipOf(ctx, conversationId, callerId)) ??
				(await takenByBlock(ctx, conversationId, callerId));
			const other = membership && (await counterpartOf(ctx, membership));
			if (!other) {
				throw chatNotFound();
			}
			if (!itemId && (await isLongGone(ctx, conversationId, other, now))) {
				throw messageNotHeld();
			}
			const anchor = itemId
				? await reportedMessage(ctx, membership, itemId, now)
				: await latestMessage(ctx, conversationId);
			return { anchor, conversationId, itemId, other };
		}),
	returns: filedValidator,
});

/**
 * Reports a message of the other person's. An action, so that it is made now or not at all
 * (`requestNow`): the phone keeps what they wrote, and says that it didn't go.
 */
export const reportItem = action({
	args: itemArgs,
	handler: async (ctx, item): Promise<Filed> =>
		await ctx.runMutation(internal.chat.reports.file, item),
	returns: filedValidator,
});

/** The same of the person, with the latest of the chat. */
export const reportPerson = action({
	args: personArgs,
	handler: async (ctx, person): Promise<Filed> =>
		await ctx.runMutation(internal.chat.reports.file, person),
	returns: filedValidator,
});
