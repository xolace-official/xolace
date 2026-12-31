import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { requireAuth } from "../lib/auth";

/** "Hide this": it is never their peer line again. */
export const hide = mutation({
	args: { reflectionId: v.id("reflections") },
	handler: async (ctx, { reflectionId }) => {
		const { profile } = await requireAuth(ctx);
		const hidden = await ctx.db
			.query("reflection_hides")
			.withIndex("by_emotionalProfileId_and_reflectionId", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("reflectionId", reflectionId)
			)
			.first();
		if (!hidden && (await ctx.db.get("reflections", reflectionId))) {
			await ctx.db.insert("reflection_hides", {
				emotionalProfileId: profile._id,
				reflectionId,
			});
		}
		return null;
	},
	returns: v.null(),
});
