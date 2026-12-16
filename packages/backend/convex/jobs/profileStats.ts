import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { rankReplace } from "../lib/aggregates";
import { gateUnderstandings, memoryAccess } from "../memory/gate";
import { attributeSession } from "../outreach/attribution";

/**
 * Update emotional profile stats after a session completes.
 * Updates sessionCount, dominantEmotionTags, averageSessionDuration.
 */
export const updateAfterSession = internalMutation({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			return;
		}

		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session || session.state !== "completed") {
			return;
		}

		const now = Date.now();
		const newSessionCount = profile.sessionCount + 1;

		// Update average duration
		let newAvgDuration = profile.averageSessionDuration;
		if (session.sessionDuration) {
			if (profile.averageSessionDuration) {
				// Incremental average
				newAvgDuration =
					profile.averageSessionDuration +
					(session.sessionDuration - profile.averageSessionDuration) /
						newSessionCount;
			} else {
				newAvgDuration = session.sessionDuration;
			}
		}

		// Streak + lastSessionAt moved to recordActivity, called in the same
		// transaction as the completion (sessions.ts finalizeCompletion, #433).

		// Update dominant emotion tags + frequent words from recent metadata.
		// One bounded scan feeds both — words ride along on the emotion loop.
		const recentMetadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_theme", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(50);

		// Their words only as the memory gate lets them be recited: none with
		// personal memory off, none of a crisis session, none from before memory
		// was last turned back on (#1075). How each session felt counts as is.
		const access = await memoryAccess(ctx, args.emotionalProfileId, "insights");
		const gated = await gateUnderstandings(ctx, access, recentMetadata);

		const emotionCounts: Record<string, number> = {};
		// Normalized word frequency: lowercase+trim key so "Stuck"/"stuck" merge.
		const wordCounts = new Map<string, number>();
		for (const m of gated) {
			emotionCounts[m.primaryEmotion] =
				(emotionCounts[m.primaryEmotion] ?? 0) + 1;
			for (const raw of m.userLanguageTags) {
				const key = raw.toLowerCase().trim();
				if (!key) {
					continue;
				}
				wordCounts.set(key, (wordCounts.get(key) ?? 0) + 1);
			}
		}
		const dominantEmotionTags = Object.entries(emotionCounts)
			.sort(([, a], [, b]) => b - a)
			.slice(0, 5)
			.map(([emotion]) => emotion);

		// Top 10 by count; store extras beyond the teaser's 4 for future use.
		// Only persist genuinely recurring words — singletons (count 1) aren't
		// repetition, so the teaser stays empty until a word actually repeats.
		const frequentWords = [...wordCounts.entries()]
			.filter(([, count]) => count > 1)
			.sort(([, a], [, b]) => b - a)
			.slice(0, 10)
			.map(([word, count]) => ({ count, word }));

		// Compute typicalUsagePattern after 5+ sessions
		let typicalUsagePattern = profile.typicalUsagePattern;
		if (newSessionCount >= 5) {
			const allRecent = await ctx.db
				.query("sessions")
				.withIndex("by_profile_time", (q) =>
					q.eq("emotionalProfileId", args.emotionalProfileId)
				)
				.order("desc")
				.take(40);
			const completedRecent = allRecent
				.filter((s) => s.state === "completed")
				.slice(0, 20);

			const timeOfDayToHour: Record<string, number> = {
				afternoon: 14,
				early_morning: 6,
				evening: 19,
				late_night: 23,
				morning: 10,
			};

			const dayCounts: Record<number, number> = {};
			const hourCounts: Record<number, number> = {};
			for (const s of completedRecent) {
				if (s.dayOfWeek !== undefined) {
					dayCounts[s.dayOfWeek] = (dayCounts[s.dayOfWeek] ?? 0) + 1;
				}
				if (s.timeOfDay) {
					const hour = timeOfDayToHour[s.timeOfDay];
					if (hour !== undefined) {
						hourCounts[hour] = (hourCounts[hour] ?? 0) + 1;
					}
				}
			}

			const modeDay = Object.entries(dayCounts).sort(
				([, a], [, b]) => b - a
			)[0];
			const modeHour = Object.entries(hourCounts).sort(
				([, a], [, b]) => b - a
			)[0];
			if (modeDay && modeHour) {
				typicalUsagePattern = {
					dayOfWeek: Number(modeDay[0]),
					hourOfDay: Number(modeHour[0]),
				};
			}
		}

		// Recomputed whole each run, never the last list kept: an older one may
		// hold words the gate now screens out (a crisis session's, or words from
		// before memory was turned back on).
		const keptWords = frequentWords.length > 0 ? frequentWords : undefined;
		await ctx.db.patch("emotional_profiles", args.emotionalProfileId, {
			averageSessionDuration: newAvgDuration,
			dominantEmotionTags:
				dominantEmotionTags.length > 0
					? dominantEmotionTags
					: profile.dominantEmotionTags,
			firstSessionAt: profile.firstSessionAt ?? now,
			frequentWords: keptWords,
			sessionCount: newSessionCount,
			typicalUsagePattern,
			updatedAt: now,
		});

		// sessionCount just moved — keep the percentile aggregate in step.
		await rankReplace(ctx, profile);

		// Attribute this session to the latest push or message the layer
		// delivered in the last 24h, if nothing has claimed it yet: covers
		// organic returns (no tap required). Read from the layer (#764); the
		// push's `notification_log` row is marked too, for shipped builds.
		await attributeSession(ctx, args.emotionalProfileId, now);

		// Check for milestone notification
		const milestoneMessages: Record<number, string> = {
			1: "You showed up. That's the hardest part.",
			7: "A week of showing up for yourself. That takes something real.",
			30: "30 sessions. You've built a practice of listening to yourself.",
			100: "100 sessions. What started as a moment has become a practice.",
		};

		const milestoneMessage = milestoneMessages[newSessionCount];
		if (milestoneMessage) {
			// The layer applies the milestone toggle and the push switch (#764).
			await ctx.runMutation(internal.outreach.enqueue.enqueue, {
				content: { body: milestoneMessage },
				dedupeKey: `milestone:${args.emotionalProfileId}:${newSessionCount}`,
				emotionalProfileId: args.emotionalProfileId,
				intent: "milestone",
				provenance: {
					triggerReason: `Session count reached ${newSessionCount}`,
				},
			});
		}
	},
});
