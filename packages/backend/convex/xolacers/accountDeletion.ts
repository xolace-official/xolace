import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { hasBlocked } from "../chat/core/blocks";
import { hasReader } from "../chat/core/conversations";
import {
	ERASE_FROM,
	erasePlaceValidator,
	eraseSome,
	removeMember,
} from "../chat/core/departure";
import { drainChatBlocks } from "../chat/core/erasure";
import { endConversation, statusOf } from "../chat/core/lifecycle";
import { chatLive } from "../chat/live";
import { deleteConversationRow } from "../lib/conversationErasure";
import { isBlocked } from "../lib/conversationGating";
import { answerAsStopped, freezeOnStream, say } from "./moves";
import { notifyConversation } from "./notify";
import { blockedOnStream } from "./read";

/**
 * What becomes of someone's Xolacer chats when their account is deleted (ADR 0016,
 * `docs/plan/chat-v1.md` §5.6). With Chat v1 on, the other person keeps the chat and what they
 * wrote: it ends, and the one who left is taken out of it, chat by chat and a piece at a time, so
 * that one that fails holds up neither the others nor the account. Once nobody is left who can read
 * a chat, all of it goes. With Chat v1 off the whole chat goes at once, for both.
 *
 * Which of the two it is, is decided as the deletion comes to a chat. It then ends the way it
 * began, whatever becomes of the switch.
 */

type Row = Doc<"xolacer_conversations">;
type ProfileId = Id<"emotional_profiles">;

const BATCH = 100;

/** Rows from Stream alone that one call takes, each with up to 100 rows of what the check said. */
const FROM_STREAM = 25;

/** Some of the rows this hasn't come to: those with a chat in the core, or those with none. */
async function rowsLeft(
	ctx: MutationCtx,
	profileId: ProfileId,
	{ inCore, most }: { inCore: boolean; most: number }
): Promise<Row[]> {
	const asSeeker = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_userDeletedAt_and_conversation", (q) => {
			const left = q
				.eq("userProfileId", profileId)
				.eq("userDeletedAt", undefined);
			return inCore
				? left.gt("conversationId", undefined)
				: left.eq("conversationId", undefined);
		})
		.take(most);
	const asXolacer = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_xolacer_xolacerDeletedAt_and_conversation", (q) => {
			const left = q
				.eq("xolacerProfileId", profileId)
				.eq("xolacerDeletedAt", undefined);
			return inCore
				? left.gt("conversationId", undefined)
				: left.eq("conversationId", undefined);
		})
		.take(most);
	return [
		...asSeeker,
		...asXolacer.filter(({ userProfileId }) => userProfileId !== profileId),
	].slice(0, most);
}

/**
 * A step of the account's deletion (`jobs/accountDeletion.ts`). True while more may remain. Chats
 * in the core come first: a row with none may be what says that the pair's other one is over. The
 * blocks on them and by them go last, for until then they say what a seeker is told.
 */
export async function drainChats(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const chats = await rowsLeft(ctx, profileId, {
		inCore: true,
		// One that goes whole can take all that one call may read and delete.
		most: chatLive() ? BATCH : 1,
	});
	const rows =
		chats.length > 0
			? chats
			: await rowsLeft(ctx, profileId, { inCore: false, most: FROM_STREAM });
	for (const row of rows) {
		await leaveOne(ctx, row, profileId);
	}
	return rows.length > 0 || (await drainChatBlocks(ctx, profileId));
}

/** It began to go whole and has more to go: marked, though it isn't kept for either of them. */
const goesWhole = ({ erasingSince, userDeletedAt, xolacerDeletedAt }: Row) =>
	erasingSince !== undefined &&
	userDeletedAt === undefined &&
	xolacerDeletedAt === undefined;

/** Where it has more to it than one call takes, the row is still there for the next. */
async function leaveOne(
	ctx: MutationCtx,
	row: Row,
	profileId: ProfileId
): Promise<void> {
	const now = Date.now();
	const isXolacer = row.xolacerProfileId === profileId;
	const isKept = chatLive() && !goesWhole(row);
	if (isKept && row.conversationId) {
		// Before the row closes, which is what it goes by.
		const wasOver = await blockedOnStream(ctx, row.conversationId);
		await ctx.db.patch("xolacer_conversations", row._id, {
			erasingSince: now,
			wasOver: wasOver || undefined,
			...(isXolacer
				? { ...(await answerLeft(ctx, row, now)), xolacerDeletedAt: now }
				: { userDeletedAt: now }),
		});
		await ctx.scheduler.runAfter(0, internal.xolacers.accountDeletion.leave, {
			chatId: row._id,
			profileId,
		});
		return;
	}
	if (isKept && isXolacer && (await keepAnswer(ctx, row, now))) {
		return;
	}
	if (!(await deleteConversationRow(ctx, row._id))) {
		await ctx.db.patch("xolacer_conversations", row._id, { erasingSince: now });
	}
}

/**
 * A first request to a Xolacer whose account goes. Its seeker is told what they always are, so the
 * row stays for that. False where there is nothing to tell.
 */
async function keepAnswer(
	ctx: MutationCtx,
	row: Row,
	now: number
): Promise<boolean> {
	const { unseenAnswer } = row;
	const left = { unseenAnswer, ...(await answerLeft(ctx, row, now)) };
	if (!left.unseenAnswer) {
		return false;
	}
	await ctx.db.patch("xolacer_conversations", row._id, {
		...left,
		xolacerDeletedAt: now,
	});
	return true;
}

/**
 * What changes of the seeker's answer as the Xolacer's account goes. A request that waits gets its
 * no at once. One they had an answer to keeps it, unless they had blocked the Xolacer: that hid it,
 * and the block goes with the account.
 */
async function answerLeft(ctx: MutationCtx, row: Row, now: number) {
	if (row.status === "requested") {
		const { push, unseenAnswer } = answerAsStopped(row, now);
		await notifyConversation(ctx, push, row._id, row.userProfileId);
		return {
			closedReason: unseenAnswer,
			requestExpiresAt: undefined,
			status: "closed" as const,
			unseenAnswer,
		};
	}
	return (await hasBlocked(ctx, row.userProfileId, row.xolacerProfileId))
		? { answerShownAt: undefined, unseenAnswer: undefined }
		: {};
}

const chatArgs = {
	chatId: v.id("xolacer_conversations"),
	/** Whose account is deleted. */
	profileId: v.id("emotional_profiles"),
};

/**
 * Ends the chat and takes them out of it, before anything of theirs goes: from here on nothing is
 * sent there, and what was being checked is never let through. Then erases what they left, or all of
 * it where nobody can read it any more. Done again, it goes on from what is left.
 */
export const leave = internalMutation({
	args: chatArgs,
	handler: async (ctx, { chatId, profileId }) => {
		const row = await ctx.db.get("xolacer_conversations", chatId);
		if (!row?.conversationId) {
			return null;
		}
		const { conversationId, streamChannelId, wasOver } = row;
		const now = Date.now();
		if (streamChannelId) {
			await freezeOnStream(ctx, streamChannelId);
		}
		await ctx.db.patch("xolacer_conversations", chatId, {
			blockedByProfileId: undefined,
			// A block is what says that both of a pair's chats are over.
			closedReason: isBlocked(row.closedReason) ? "blocked" : "account_deleted",
			requestExpiresAt: undefined,
			restingReason: undefined,
			status: "closed",
			// What the Xolacer knew them as.
			...(row.userProfileId === profileId && { camperTag: undefined }),
		});
		if ((await statusOf(ctx, conversationId)) !== "closed") {
			await endConversation(ctx, conversationId, now);
			if (!wasOver) {
				await say(ctx, conversationId, "ended", { now });
			}
		}
		await removeMember(ctx, { conversationId, profileId });
		const { accountDeletion } = internal.xolacers;
		if (await hasReader(ctx, conversationId)) {
			await ctx.scheduler.runAfter(0, accountDeletion.erase, {
				chatId,
				place: ERASE_FROM,
				profileId,
			});
		} else {
			await ctx.scheduler.runAfter(0, accountDeletion.purge, { chatId });
		}
		return null;
	},
	returns: v.null(),
});

/** Erases some of what they left in a chat the other keeps, and then the rest. */
export const erase = internalMutation({
	args: { ...chatArgs, place: erasePlaceValidator },
	handler: async (ctx, { chatId, place, profileId }) => {
		const row = await ctx.db.get("xolacer_conversations", chatId);
		// With no reader, the other's account is deleted too by now, and `purge` takes it all.
		if (!(row?.conversationId && (await hasReader(ctx, row.conversationId)))) {
			return null;
		}
		const next = await eraseSome(
			ctx,
			{ conversationId: row.conversationId, profileId },
			{ now: Date.now(), place }
		);
		if (next) {
			await ctx.scheduler.runAfter(0, internal.xolacers.accountDeletion.erase, {
				chatId,
				place: next,
				profileId,
			});
		} else if (!(row.userDeletedAt && row.xolacerDeletedAt)) {
			// With both going, the other's part of it is still to come, and may fail.
			await ctx.db.patch("xolacer_conversations", chatId, {
				erasingSince: undefined,
				wasOver: undefined,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** Deletes a chat that nobody can read any more, a batch a call. */
export const purge = internalMutation({
	args: { chatId: v.id("xolacer_conversations") },
	handler: async (ctx, { chatId }) => {
		if (
			(await ctx.db.get("xolacer_conversations", chatId)) &&
			!(await deleteConversationRow(ctx, chatId))
		) {
			await ctx.scheduler.runAfter(0, internal.xolacers.accountDeletion.purge, {
				chatId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** Longer than any chat takes. */
const STUCK_AFTER_MS = 2 * 60 * 60 * 1000;

/**
 * The cron's: starts again where the erasing of a chat failed and nothing went on from there, or
 * where whoever began it was back before all of it went.
 */
export const resume = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const stuck = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_erasingSince", (q) =>
				q.gt("erasingSince", 0).lte("erasingSince", now - STUCK_AFTER_MS)
			)
			.take(BATCH);
		for (const row of stuck) {
			// Behind the others, or a few that always fail would keep them waiting.
			await ctx.db.patch("xolacer_conversations", row._id, {
				erasingSince: now,
			});
			if (goesWhole(row)) {
				if (row.streamChannelId) {
					// They may be back, and with the row gone nothing checks what an old build sends there.
					await freezeOnStream(ctx, row.streamChannelId);
				}
				await ctx.scheduler.runAfter(
					0,
					internal.xolacers.accountDeletion.purge,
					{ chatId: row._id }
				);
			}
			for (const [deletedAt, profileId] of [
				[row.userDeletedAt, row.userProfileId],
				[row.xolacerDeletedAt, row.xolacerProfileId],
			] as const) {
				if (deletedAt !== undefined) {
					await ctx.scheduler.runAfter(
						0,
						internal.xolacers.accountDeletion.leave,
						{ chatId: row._id, profileId }
					);
				}
			}
		}
		return null;
	},
	returns: v.null(),
});
