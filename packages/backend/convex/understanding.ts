import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, type QueryCtx } from "./_generated/server";

export type Understanding = Doc<"emotional_metadata">;

export const getUnderstanding = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args): Promise<Understanding | null> =>
		understandingOf(ctx, args.sessionId),
});

export async function understandingOf(
	ctx: QueryCtx,
	sessionId: Id<"sessions">
): Promise<Understanding | null> {
	return await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.unique();
}

export async function recentUnderstandings(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit: number
): Promise<Understanding[]> {
	return await ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_createdAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc")
		.take(limit);
}
