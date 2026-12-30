import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { endConversation, statusOf } from "../chat/core/lifecycle";
import { isBanned } from "../chat/moderation/restrictions";
import { requestLapsed } from "../lib/conversationGating";
import { closeWaiting, declineWaiting } from "./answer";
import { lapseWaiting } from "./expiry";
import { freezeOnStream, refuseWaiting, say } from "./moves";
import { blockedOnStream } from "./read";

/**
 * Whoever Xolace bans from chat loses every chat they have, on either side of it
 * (`docs/plan/chat-v1.md` §5.5). To the other person each ends as any chat does, and nobody is told
 * why, or that it was anyone's doing.
 */

type Row = Doc<"xolacer_conversations">;
type ProfileId = Id<"emotional_profiles">;

const BATCH = 25;
/** Where a chat, or a request for one, isn't over. */
const LIVE = ["open", "resting", "requested"] as const;

/** Theirs that aren't over, a batch of them unless told how many. */
export async function liveChatsOf(
	ctx: QueryCtx,
	profileId: ProfileId,
	most = BATCH
): Promise<Row[]> {
	const rows: Row[] = [];
	for (const status of LIVE) {
		const asSeeker = ctx.db
			.query("xolacer_conversations")
			.withIndex("by_user_and_status", (q) =>
				q.eq("userProfileId", profileId).eq("status", status)
			);
		const asXolacer = ctx.db
			.query("xolacer_conversations")
			.withIndex("by_xolacer_and_status", (q) =>
				q.eq("xolacerProfileId", profileId).eq("status", status)
			);
		for (const chats of [asSeeker, asXolacer]) {
			rows.push(...(await chats.take(most - rows.length)));
			if (rows.length === most) {
				return rows;
			}
		}
	}
	return rows;
}

/** A first request, with no chat yet. Its seeker is told what they always are. */
async function settleRequest(
	ctx: MutationCtx,
	row: Row,
	{ now, profileId }: { now: number; profileId: ProfileId }
): Promise<void> {
	if (row.userProfileId === profileId) {
		// Theirs: it goes from the Xolacer's list, and there is nobody to tell.
		await closeWaiting(ctx, row, { closedReason: "expired" });
	} else if (requestLapsed(row, now)) {
		await lapseWaiting(ctx, row);
	} else {
		await declineWaiting(ctx, row, { isTheirs: false });
	}
}

/** Ends one chat, its row and its conversation together, like an End (`lifecycle.end`). */
async function endOne(
	ctx: MutationCtx,
	row: Row,
	{ now, profileId }: { now: number; profileId: ProfileId }
): Promise<void> {
	const { _id, conversationId, streamChannelId } = row;
	if (row.status === "requested" && !conversationId) {
		await settleRequest(ctx, row, { now, profileId });
		return;
	}
	if (streamChannelId) {
		await freezeOnStream(ctx, streamChannelId);
	}
	// Before the row closes, which is what it goes by.
	const isOver =
		conversationId === undefined ||
		(await blockedOnStream(ctx, conversationId));
	await ctx.db.patch("xolacer_conversations", _id, {
		closedReason: "xolacer_left",
		requestExpiresAt: undefined,
		restingReason: undefined,
		status: "closed",
		...(row.xolacerProfileId === profileId && (await refuseWaiting(ctx, row))),
	});
	if (conversationId && (await statusOf(ctx, conversationId)) !== "closed") {
		await endConversation(ctx, conversationId, now);
		if (!isOver) {
			await say(ctx, conversationId, "ended", { now });
		}
	}
}

/**
 * Ends all they have, a batch at a time. Each batch is whole or not at all, and the next goes by
 * what is still left, so it can be run again at any point. Stops if staff lifted the ban meanwhile.
 */
export const endForBan = internalMutation({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) => {
		if (!(await isBanned(ctx, profileId))) {
			return null;
		}
		const rows = await liveChatsOf(ctx, profileId);
		const now = Date.now();
		for (const row of rows) {
			await endOne(ctx, row, { now, profileId });
		}
		if (rows.length === BATCH) {
			await ctx.scheduler.runAfter(0, internal.xolacers.ban.endForBan, {
				profileId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** One chat of theirs by itself, for the daily check: one that can't be ended keeps no other open. */
export const endOneForBan = internalMutation({
	args: {
		chatId: v.id("xolacer_conversations"),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { chatId, profileId }) => {
		const row = await ctx.db.get("xolacer_conversations", chatId);
		if (row && row.status !== "closed" && (await isBanned(ctx, profileId))) {
			await endOne(ctx, row, { now: Date.now(), profileId });
		}
		return null;
	},
	returns: v.null(),
});
