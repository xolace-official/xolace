import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { hasReader } from "../chat/core/conversations";
import {
	ERASE_FROM,
	erasePlaceValidator,
	eraseSome,
	removeMember,
} from "../chat/core/departure";
import { endConversation, statusOf } from "../chat/core/lifecycle";
import { chatLive } from "../chat/live";
import { deleteConversationRow } from "../lib/conversationErasure";
import { isBlocked } from "../lib/conversationGating";
import { answerAsStopped, freezeOnStream, refuseWaiting, say } from "./moves";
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

/** A step of the account's deletion (`jobs/accountDeletion.ts`). True while more remain. */
export async function drainChats(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const asSeeker = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_userDeletedAt", (q) =>
			q.eq("userProfileId", profileId).eq("userDeletedAt", undefined)
		)
		.take(BATCH);
	const asXolacer = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_xolacer_and_xolacerDeletedAt", (q) =>
			q.eq("xolacerProfileId", profileId).eq("xolacerDeletedAt", undefined)
		)
		.take(BATCH);
	let more = [asSeeker, asXolacer].some((side) => side.length === BATCH);
	const rows = [
		...asSeeker,
		...asXolacer.filter(({ userProfileId }) => userProfileId !== profileId),
	];
	// Those that are kept first: a row that goes may be what says that the pair's other one is over.
	for (const row of [
		...rows.filter(({ conversationId }) => conversationId),
		...rows.filter(({ conversationId }) => !conversationId),
	]) {
		more = !(await leaveOne(ctx, row, profileId)) || more;
	}
	return more;
}

/** False: it has more to it than one call takes. */
async function leaveOne(
	ctx: MutationCtx,
	row: Row,
	profileId: ProfileId
): Promise<boolean> {
	const now = Date.now();
	const isXolacer = row.xolacerProfileId === profileId;
	if (chatLive() && row.conversationId) {
		await ctx.db.patch("xolacer_conversations", row._id, {
			erasingSince: now,
			...(isXolacer ? { xolacerDeletedAt: now } : { userDeletedAt: now }),
		});
		await ctx.scheduler.runAfter(0, internal.xolacers.accountDeletion.leave, {
			chatId: row._id,
			profileId,
			wasOver: await blockedOnStream(ctx, row.conversationId),
		});
		return true;
	}
	if (chatLive() && isXolacer && (await keepAnswer(ctx, row, now))) {
		return true;
	}
	return await deleteConversationRow(ctx, row._id);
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
	if (row.status !== "requested") {
		if (!row.unseenAnswer) {
			return false;
		}
		await ctx.db.patch("xolacer_conversations", row._id, {
			xolacerDeletedAt: now,
		});
		return true;
	}
	const { push, unseenAnswer } = answerAsStopped(row, now);
	await ctx.db.patch("xolacer_conversations", row._id, {
		closedReason: unseenAnswer,
		requestExpiresAt: undefined,
		status: "closed",
		unseenAnswer,
		xolacerDeletedAt: now,
	});
	await notifyConversation(ctx, push, row._id, row.userProfileId);
	return true;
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
	args: {
		...chatArgs,
		/** A block on Stream had ended it, to both. Its row may be gone since. */
		wasOver: v.optional(v.boolean()),
	},
	handler: async (ctx, { chatId, profileId, wasOver }) => {
		const row = await ctx.db.get("xolacer_conversations", chatId);
		if (!row?.conversationId) {
			return null;
		}
		const { conversationId, streamChannelId } = row;
		const now = Date.now();
		// Before the row closes, which is what it goes by.
		const isOver = wasOver ?? (await blockedOnStream(ctx, conversationId));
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
			...(row.xolacerProfileId === profileId
				? await refuseWaiting(ctx, row)
				: // What the Xolacer knew them as.
					{ camperTag: undefined }),
		});
		if ((await statusOf(ctx, conversationId)) !== "closed") {
			await endConversation(ctx, conversationId, now);
			if (!isOver) {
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

/** The cron's: starts again where the erasing of a chat failed and nothing went on from there. */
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
