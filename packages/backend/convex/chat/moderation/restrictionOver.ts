import { v } from "convex/values";
import { internalMutation } from "../../_generated/server";

/**
 * Marks a restriction as it runs out. Nothing reads the mark: writing it is what makes the screens
 * they have open ask again, since a live query runs again when what it read changes, not when time
 * passes.
 */
export const mark = internalMutation({
	args: { restrictionId: v.id("moderation_restrictions") },
	handler: async (ctx, { restrictionId }) => {
		const row = await ctx.db.get("moderation_restrictions", restrictionId);
		const now = Date.now();
		// Lifted, or another took its place, is a change they have had.
		if (row && row.liftedAt === undefined && (row.until ?? 0) <= now) {
			await ctx.db.patch("moderation_restrictions", restrictionId, {
				overAt: now,
			});
		}
		return null;
	},
	returns: v.null(),
});
