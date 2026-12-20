import { ConvexError, v } from "convex/values";
import { mutation } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { findAchievement } from "./catalog";
import { earnedRows, SHELF_BADGES } from "./display";

export const PIN_LIMIT = SHELF_BADGES;

/**
 * Pins or unpins one earned badge. Idempotent. A pin past the limit is refused
 * rather than replacing one.
 */
export const setPinned = mutation({
	args: { achievementId: v.string(), pinned: v.boolean() },
	handler: async (ctx, { achievementId, pinned }) => {
		const { profile } = await requireAuth(ctx);
		const row = await ctx.db
			.query("user_achievements")
			.withIndex("by_emotionalProfileId_and_achievementId", (q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.eq("achievementId", achievementId)
			)
			.unique();
		if (!row) {
			throw new ConvexError({ code: "not_earned" });
		}
		if (pinned === (row.pinnedAt !== undefined)) {
			return null;
		}
		if (!pinned) {
			await ctx.db.patch("user_achievements", row._id, {
				pinnedAt: undefined,
			});
			return null;
		}
		if (!findAchievement(achievementId)) {
			throw new ConvexError({ code: "not_earned" });
		}
		const pins = (await earnedRows(ctx, profile._id)).filter(
			(r) => r.pinnedAt !== undefined && findAchievement(r.achievementId)
		);
		if (pins.length >= PIN_LIMIT) {
			throw new ConvexError({ code: "pin_limit_reached" });
		}
		await ctx.db.patch("user_achievements", row._id, { pinnedAt: Date.now() });
		return null;
	},
	returns: v.null(),
});
