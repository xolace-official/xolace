import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../_generated/server";
import { messageById } from "../core/delivery";
import { unansweredChecks } from "./verdicts";

/**
 * A check that failed or was lost may have missed a crisis, so it is run again after the
 * message was decided on. Its answer only leaves a verdict and brings help: a message is
 * decided on once (`core/delivery.ts`).
 */

const MINUTE_MS = 60_000;
/** The first is past the time any request is given; the last outlasts a short outage. */
const RECHECK_AFTER_MS = [15_000, 2 * MINUTE_MS, 15 * MINUTE_MS];

/** Has a decided message's checks looked at again, if any has yet to answer in full. */
export async function startRecheck(
	ctx: MutationCtx,
	itemId: Id<"chat_items">
): Promise<void> {
	if ((await unansweredChecks(ctx, itemId)).length > 0) {
		await scheduleRecheck(ctx, itemId, 0);
	}
}

async function scheduleRecheck(
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	tried: number
) {
	const after = RECHECK_AFTER_MS[tried];
	if (after !== undefined) {
		await ctx.scheduler.runAfter(
			after,
			internal.chat.moderation.recheck.again,
			{ itemId, tried }
		);
	}
}

/** The next one is set here, not by the checks, which could be lost again. */
export const again = internalMutation({
	args: { itemId: v.id("chat_items"), tried: v.number() },
	handler: async (ctx, { itemId, tried }) => {
		const item = await messageById(ctx, itemId);
		// What its author took away isn't read again.
		if (!item || item.deletedAt) {
			return null;
		}
		const checks = await unansweredChecks(ctx, itemId);
		if (checks.length > 0) {
			await ctx.scheduler.runAfter(0, internal.chat.moderation.check.run, {
				checks,
				itemId,
			});
			await scheduleRecheck(ctx, itemId, tried + 1);
		}
		return null;
	},
	returns: v.null(),
});
