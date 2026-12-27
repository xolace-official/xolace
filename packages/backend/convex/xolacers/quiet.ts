import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { quietSince, statusOf } from "../chat/core/lifecycle";
import { chatLive } from "../chat/live";
import { isBlocked } from "../lib/conversationGating";
import { rowOf } from "./lifecycle";
import { restChat } from "./moves";

const QUIET_AFTER_MS = 14 * 24 * 60 * 60 * 1000;
const BATCH = 50;

/**
 * Rests the chats where nobody has said anything for 14 days. While Chat v1 is off the old sweep
 * does it instead (`xolacerChat.sweep`), and that one stands down while it is on. One it leaves
 * open stays the quietest there is, so a run goes on from where the last one stopped. The first
 * also has `mend` look for those it can't see.
 */
export const sweep = internalMutation({
	args: {
		/** Where the run that asked for this one stopped, and what it called quiet. */
		from: v.optional(v.object({ before: v.number(), cursor: v.string() })),
	},
	handler: async (ctx, { from }) => {
		if (!chatLive()) {
			return null;
		}
		if (!from) {
			await ctx.scheduler.runAfter(0, internal.xolacers.quiet.mend, {});
		}
		const now = Date.now();
		const before = from?.before ?? now - QUIET_AFTER_MS;
		const { cursor, ids, isDone } = await quietSince(
			ctx,
			"xolacer_chat",
			before,
			{ cursor: from?.cursor ?? null, numItems: BATCH }
		);
		for (const conversationId of ids) {
			const row = await rowOf(ctx, conversationId);
			// Until the switch they may have been talking on Stream, which the core knows nothing of.
			if (
				row &&
				// A request that waits is answered, or lapses, and the chat rests with it.
				row.status !== "requested" &&
				!isBlocked(row.closedReason) &&
				(row.lastMessageAt ?? 0) <= before
			) {
				await restChat(ctx, row, { now });
			}
		}
		if (!isDone) {
			await ctx.scheduler.runAfter(0, internal.xolacers.quiet.sweep, {
				from: { before, cursor },
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Rests the row of a chat that rests in the core already: nobody can write there, and the row
 * alone being open takes one of both people's places. `sweep` reads only what is open in the core.
 */
export const mend = internalMutation({
	args: { cursor: v.optional(v.string()) },
	handler: async (ctx, { cursor = null }) => {
		if (!chatLive()) {
			return null;
		}
		const { continueCursor, isDone, page } = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_status_and_lastMessageAt", (q) => q.eq("status", "open"))
			.paginate({ cursor, numItems: BATCH });
		for (const row of page) {
			if (
				row.conversationId &&
				(await statusOf(ctx, row.conversationId)) === "resting"
			) {
				await restChat(ctx, row, { now: Date.now() });
			}
		}
		if (!isDone) {
			await ctx.scheduler.runAfter(0, internal.xolacers.quiet.mend, {
				cursor: continueCursor,
			});
		}
		return null;
	},
	returns: v.null(),
});
