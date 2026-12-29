import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { clearSomeReactions } from "./core/reactions";
import {
	reactToAnnouncement as change,
	forgetReactionsBy,
	isRollupLost,
	rollUp,
} from "./core/reactionTotals";

/**
 * When the totals under an announcement are counted (`core/reactionTotals.ts`): once in this time
 * at the most, however many react. Each count has every open thread asked for again.
 */
const ROLLUP_MS = 10_000;

const countSoon = (ctx: MutationCtx) =>
	ctx.scheduler.runAfter(ROLLUP_MS, internal.chat.reactionTotals.count, {});

/** Puts someone's reaction on an announcement, or takes it off, and sees to it being counted. */
export async function reactToAnnouncement(
	...[ctx, ...said]: Parameters<typeof change>
): Promise<void> {
	if (await change(ctx, ...said)) {
		await countSoon(ctx);
	}
}

/** Runs again until every change is counted. */
export const count = internalMutation({
	args: {},
	handler: async (ctx) => {
		const left = await rollUp(ctx, Date.now());
		if (left === "full") {
			await ctx.scheduler.runAfter(0, internal.chat.reactionTotals.count, {});
		} else if (left === "some") {
			await countSoon(ctx);
		}
		return null;
	},
	returns: v.null(),
});

/** Starts the count again if one was lost: the changes keep, but each took it to be coming. */
export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		if (await isRollupLost(ctx, Date.now())) {
			await ctx.scheduler.runAfter(0, internal.chat.reactionTotals.count, {});
		}
		return null;
	},
	returns: v.null(),
});

const CLEARED_AT_ONCE = 1000;

/**
 * Takes every reaction off a deleted announcement, in calls of their own. The delete itself reads
 * none: each that comes meanwhile would start it over, and in a rush it might never get through.
 * Once it is deleted nobody can react to it.
 */
export async function clearReactionsTo(
	ctx: MutationCtx,
	itemId: Id<"chat_items">
): Promise<void> {
	await ctx.scheduler.runAfter(0, internal.chat.reactionTotals.clear, {
		itemId,
	});
}

export const clear = internalMutation({
	args: { itemId: v.id("chat_items") },
	handler: async (ctx, { itemId }) => {
		const { more } = await clearSomeReactions(ctx, itemId, CLEARED_AT_ONCE);
		if (more) {
			await clearReactionsTo(ctx, itemId);
		}
		return null;
	},
	returns: v.null(),
});

/** Account deletion: their reactions to announcements. True while more remain. */
export async function drainReactions(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const { first, more } = await forgetReactionsBy(ctx, profileId);
	if (first) {
		await countSoon(ctx);
	}
	return more;
}
