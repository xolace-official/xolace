import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { rankReplace } from "../lib/aggregates";
import { isUnread } from "../lib/understandingVocab";
import { gateUnderstandings, memoryAccess } from "../memory/gate";
import { attributeSession } from "../outreach/attribution";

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
		if (session?.state !== "completed") {
			return;
		}

		const now = Date.now();
		const newSessionCount = profile.sessionCount + 1;

		let newAvgDuration = profile.averageSessionDuration;
		if (session.sessionDuration) {
			if (profile.averageSessionDuration) {
				newAvgDuration =
					profile.averageSessionDuration +
					(session.sessionDuration - profile.averageSessionDuration) /
						newSessionCount;
			} else {
				newAvgDuration = session.sessionDuration;
			}
		}

		const recentMetadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_theme", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(50);

		const access = await memoryAccess(ctx, args.emotionalProfileId, "insights");
		const gated = await gateUnderstandings(ctx, access, recentMetadata);

		const emotionCounts: Record<string, number> = {};
		const wordCounts = new Map<string, number>();
		for (const m of gated) {
			if (!isUnread(m)) {
				emotionCounts[m.primaryEmotion] =
					(emotionCounts[m.primaryEmotion] ?? 0) + 1;
			}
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

		const frequentWords = [...wordCounts.entries()]
			.filter(([, count]) => count > 1)
			.sort(([, a], [, b]) => b - a)
			.slice(0, 10)
			.map(([word, count]) => ({ count, word }));

		let { typicalUsagePattern } = profile;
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

			const [modeDay] = Object.entries(dayCounts).sort(([, a], [, b]) => b - a);
			const [modeHour] = Object.entries(hourCounts).sort(
				([, a], [, b]) => b - a
			);
			if (modeDay && modeHour) {
				typicalUsagePattern = {
					dayOfWeek: Number(modeDay[0]),
					hourOfDay: Number(modeHour[0]),
				};
			}
		}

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

		await rankReplace(ctx, profile);

		await attributeSession(ctx, args.emotionalProfileId, now);

		const milestoneMessages: Record<number, string> = {
			1: "You showed up. That's the hardest part.",
			7: "A week of showing up for yourself. That takes something real.",
			30: "30 sessions. You've built a practice of listening to yourself.",
			100: "100 sessions. What started as a moment has become a practice.",
		};

		const milestoneMessage = milestoneMessages[newSessionCount];
		if (milestoneMessage) {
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
