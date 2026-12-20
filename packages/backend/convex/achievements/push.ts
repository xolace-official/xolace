import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { HELD_RETRIES, HELD_RETRY_MS, missedPushAt } from "../lib/missedBeat";
import { achievementToggle } from "../outreach/channels";
import { isPresent } from "../presence";
import { type Achievement, findAchievement } from "./catalog";

const PUSH_LIMIT = 50;

const MISSED_AFTER_MS = 3_600_000;

const PUSHABLE_FOR_MS = 3 * 24 * 3_600_000;

function achievementPushAllowed(
	notifications: Doc<"preferences">["notifications"] | undefined
): boolean {
	return Boolean(notifications?.enabled && achievementToggle(notifications));
}

function badgePushCopy(badges: Achievement[]): {
	content: string;
	title?: string;
} {
	const [only] = badges;
	if (only && badges.length === 1) {
		return { content: only.copy, title: only.title };
	}
	return { content: `You earned ${badges.length} badges.` };
}

async function armCheck(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	at: number,
	retry?: { checkedAt: number; quietRetries: number }
): Promise<void> {
	const checkId = await ctx.scheduler.runAt(
		at,
		internal.achievements.push.sendMissedPush,
		{ emotionalProfileId, ...retry }
	);
	await ctx.db.patch("emotional_profiles", emotionalProfileId, {
		achievementPushCheck: checkId,
	});
}

export async function scheduleMissedBadgeCheck(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">
): Promise<void> {
	if (profile.achievementPushCheck) {
		const check = await ctx.db.system.get(
			"_scheduled_functions",
			profile.achievementPushCheck
		);
		if (check?.state.kind === "pending") {
			return;
		}
	}
	await armCheck(
		ctx,
		profile._id,
		missedPushAt(Date.now(), profile.typicalUsagePattern?.hourOfDay)
	);
}

export const sendMissedPush = internalMutation({
	args: {
		checkedAt: v.optional(v.number()),
		emotionalProfileId: v.id("emotional_profiles"),
		quietRetries: v.optional(v.number()),
	},
	handler: async (
		ctx,
		{ checkedAt, emotionalProfileId, quietRetries: heldRetries = 0 }
	) => {
		const rows = await ctx.db
			.query("user_achievements")
			.withIndex(
				"by_emotionalProfileId_and_source_and_seenAt_and_pushedAt",
				(q) =>
					q
						.eq("emotionalProfileId", emotionalProfileId)
						.eq("source", "live")
						.eq("seenAt", undefined)
						.eq("pushedAt", undefined)
			)
			.take(PUSH_LIMIT);
		const now = Date.now();
		const firstRun = checkedAt ?? now;
		const missed = rows
			.filter(
				(row) =>
					row.earnedAt <= firstRun - MISSED_AFTER_MS &&
					row.earnedAt > now - PUSHABLE_FOR_MS
			)
			// Oldest first, so a single badge's copy is the one the user earned first.
			.sort((a, b) => a.earnedAt - b.earnedAt);
		const hasRecent = rows.some(
			(row) => row.earnedAt > firstRun - MISSED_AFTER_MS
		);
		const badges = missed.flatMap(
			(row) => findAchievement(row.achievementId) ?? []
		);
		if (badges.length === 0 && !hasRecent) {
			return null;
		}

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.unique();
		const notifications = prefs?.notifications;
		if (!(notifications && achievementPushAllowed(notifications))) {
			return null;
		}
		const held =
			badges.length > 0 && (await isPresent(ctx, emotionalProfileId));
		if (held && heldRetries < HELD_RETRIES) {
			await armCheck(ctx, emotionalProfileId, now + HELD_RETRY_MS, {
				checkedAt: firstRun,
				quietRetries: heldRetries + 1,
			});
			return null;
		}

		if (hasRecent) {
			const profile = await ctx.db.get(
				"emotional_profiles",
				emotionalProfileId
			);
			await armCheck(
				ctx,
				emotionalProfileId,
				missedPushAt(now, profile?.typicalUsagePattern?.hourOfDay)
			);
		}
		if (held || badges.length === 0) {
			return null;
		}

		for (const row of missed) {
			await ctx.db.patch("user_achievements", row._id, { pushedAt: now });
		}
		const { content, title } = badgePushCopy(badges);
		await ctx.runMutation(internal.outreach.enqueue.enqueue, {
			content: { body: content, ...(title !== undefined && { title }) },
			dedupeKey: `achievement:${emotionalProfileId}:${firstRun}`,
			emotionalProfileId,
			intent: "achievement",
			moment: { achievementIds: missed.map((row) => row._id), kind: "badges" },
			provenance: {
				triggerReason: `Unseen badges: ${badges.map((b) => b.achievementId).join(", ")}`,
			},
		});
		return null;
	},
	returns: v.null(),
});
