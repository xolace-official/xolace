import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { requestExpiresAt } from "../lib/conversationGating";
import { closeWaiting } from "./answer";
import { notifyConversation } from "./notify";

/** Settles one that has lapsed: nobody said no to it, so it brings no wait before the next. */
export async function lapseWaiting(
	ctx: MutationCtx,
	row: Doc<"xolacer_conversations">
) {
	await closeWaiting(ctx, row, { closedReason: "expired" });
	await notifyConversation(ctx, "chat_expired", row._id, row.userProfileId);
}

const BATCH = 100;

/**
 * Closes the requests that nobody answered in time, whichever build made them. By when each
 * lapses, so that those still waiting, however many, are never read on the way to one that has.
 */
export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		// From before the field. Each is stamped once, so they aren't in the way either.
		const unstamped = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_status_and_requestExpiresAt", (q) =>
				q.eq("status", "requested").eq("requestExpiresAt", undefined)
			)
			.take(BATCH);
		for (const row of unstamped) {
			await ctx.db.patch("xolacer_conversations", row._id, {
				requestExpiresAt: requestExpiresAt(row),
			});
		}
		const lapsed = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_status_and_requestExpiresAt", (q) =>
				q
					.eq("status", "requested")
					.gt("requestExpiresAt", 0)
					.lte("requestExpiresAt", now)
			)
			.take(BATCH);
		for (const row of lapsed) {
			await lapseWaiting(ctx, row);
		}
		if (unstamped.length === BATCH || lapsed.length === BATCH) {
			await ctx.scheduler.runAfter(0, internal.xolacers.expiry.sweep, {});
		}
		return null;
	},
	returns: v.null(),
});
