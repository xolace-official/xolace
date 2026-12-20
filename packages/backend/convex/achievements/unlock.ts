import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { milestoneDetailValidator } from "../streaks/milestones";
import { badgeArt, badgeArtValidator } from "./art";
import { type Achievement, findAchievement } from "./catalog";

const UNSEEN_LIMIT = 10;
const MARK_LIMIT = 50;

export const unseen = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const rows: { achievement: Achievement; row: Doc<"user_achievements"> }[] =
			[];
		for await (const row of ctx.db
			.query("user_achievements")
			.withIndex(
				"by_emotionalProfileId_and_source_and_seenAt_and_pushedAt",
				(q) =>
					q
						.eq("emotionalProfileId", profile._id)
						.eq("source", "live")
						.eq("seenAt", undefined)
			)) {
			const achievement = findAchievement(row.achievementId);
			if (achievement) {
				rows.push({ achievement, row });
			}
			if (rows.length === UNSEEN_LIMIT) {
				break;
			}
		}
		rows.sort((a, b) => a.row.earnedAt - b.row.earnedAt);
		return await Promise.all(
			rows.map(async ({ achievement, row }) => ({
				achievementId: row.achievementId,
				art: await badgeArt(ctx, achievement.artKey),
				copy: achievement.copy,
				earnedAt: row.earnedAt,
				id: row._id,
				...(row.milestone && { milestone: row.milestone }),
				sparks: row.sparks,
				title: achievement.title,
			}))
		);
	},
	returns: v.array(
		v.object({
			achievementId: v.string(),
			art: badgeArtValidator,
			copy: v.string(),
			/** When it was earned (B14); old builds ignore it. */
			earnedAt: v.optional(v.number()),
			id: v.id("user_achievements"),
			/** A streak milestone's rung: what that day added and its week (B14). */
			milestone: v.optional(milestoneDetailValidator),
			sparks: v.number(),
			title: v.string(),
		})
	),
});

/** Stamps what the moment showed. Ids that aren't the caller's, or already seen, are skipped. */
export const markSeen = mutation({
	args: { ids: v.array(v.id("user_achievements")) },
	handler: async (ctx, { ids }) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		for (const id of ids.slice(0, MARK_LIMIT)) {
			const row = await ctx.db.get("user_achievements", id);
			if (row?.emotionalProfileId === profile._id && row.seenAt === undefined) {
				await ctx.db.patch("user_achievements", id, { seenAt: now });
			}
		}
		return null;
	},
	returns: v.null(),
});

export const foldUnseen = internalMutation({
	args: {
		achievementId: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { achievementId, emotionalProfileId }) => {
		const row = await ctx.db
			.query("user_achievements")
			.withIndex("by_emotionalProfileId_and_achievementId", (q) =>
				q
					.eq("emotionalProfileId", emotionalProfileId)
					.eq("achievementId", achievementId)
			)
			.unique();
		if (row?.source === "live" && row.seenAt === undefined) {
			await ctx.db.patch("user_achievements", row._id, { source: "backfill" });
		}
		return null;
	},
	returns: v.null(),
});
