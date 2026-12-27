import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { quietSince } from "../chat/core/lifecycle";
import { chatLive } from "../chat/live";
import { restChat, rowOf } from "./lifecycle";

const QUIET_AFTER_MS = 14 * 24 * 60 * 60 * 1000;
const BATCH = 50;

/**
 * Rests the chats where nobody has said anything for 14 days. While Chat v1 is off the old sweep
 * does it instead (`xolacerChat.sweep`), and that one stands down while it is on. One it leaves
 * open stays the quietest there is, so a run goes on from where the last one stopped.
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
				row.status !== "closed" &&
				(row.lastMessageAt ?? 0) <= before
			) {
				await restChat(ctx, row, conversationId, { now });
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
