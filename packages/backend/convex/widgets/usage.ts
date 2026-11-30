import { type Infer, v } from "convex/values";
import { mutation } from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import type { AchievementId } from "../achievements/catalog";
import { requireAuth } from "../lib/auth";

/**
 * What the app reports about a widget (#950). "opened": the app opened
 * through a `from=widget` link (#958). "placed": the device says a Xolace
 * widget is on a home or lock screen (#959; the app asserts it, which is fine
 * for a small one-off). Widen it only by adding a literal: a shipped app
 * keeps sending the old ones.
 */
const widgetEvent = v.union(v.literal("opened"), v.literal("placed"));

/** The one-off each event earns. */
const ACHIEVEMENT_FOR: Record<Infer<typeof widgetEvent>, AchievementId> = {
	opened: "widget-opened",
	placed: "widget-placed",
};

/**
 * Record a widget event for the signed-in user. Its only effect is the
 * matching achievement, through the single award path: earned once, never
 * taken back, sparks credited once. A repeat does nothing, so the app may
 * call it on every widget open.
 */
export const record = mutation({
	args: { event: widgetEvent },
	handler: async (ctx, { event }) => {
		const { profile } = await requireAuth(ctx);
		await awardAchievement(ctx, profile._id, ACHIEVEMENT_FOR[event]);
		return null;
	},
	returns: v.null(),
});
