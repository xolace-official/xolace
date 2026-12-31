import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { reminderDueSoon } from "../keptQuestions/remind";
import { suppressionFor } from "../outreach/router";
import { onEventCheckInDay } from "./gentleReturnEvent";

const GENTLE_RETURN_WINDOW_MS = 48 * 60 * 60 * 1000;
const PAGE_SIZE = 200;

export const checkGentleReturn = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
	},
	handler: async (ctx, args) => {
		const now = Date.now();
		const gentleReturnCutoff = now - GENTLE_RETURN_WINDOW_MS;

		const {
			page: profiles,
			isDone,
			continueCursor,
		} = await ctx.db
			.query("emotional_profiles")
			.paginate({ cursor: args.cursor ?? null, numItems: PAGE_SIZE });

		for (const profile of profiles) {
			if (!profile.lastSessionAt) {
				continue;
			}
			if (profile.lastSessionAt > gentleReturnCutoff) {
				continue;
			}
			if (
				await suppressionFor(
					ctx,
					{ emotionalProfileId: profile._id, intent: "gentle_return" },
					now
				)
			) {
				continue;
			}
			if (
				(await onEventCheckInDay(ctx, profile._id, now)) ||
				(await reminderDueSoon(ctx, profile._id, now))
			) {
				continue;
			}

			const hoursSince = Math.round(
				(now - profile.lastSessionAt) / (60 * 60 * 1000)
			);

			await ctx.scheduler.runAfter(
				0,
				internal.ai.generateNotification.generate,
				{
					emotionalProfileId: profile._id,
					notificationType: "gentle_return",
					scheduledFor: now,
					triggerReason: `No session in ${hoursSince}h`,
				}
			);
		}

		if (!isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.jobs.notificationTriggers.checkGentleReturn,
				{ cursor: continueCursor }
			);
		}
	},
});

export const checkPatternNudge = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
	},
	handler: async (ctx, args) => {
		const now = Date.now();
		const currentDate = new Date(now);
		const currentDay = currentDate.getUTCDay();
		const currentHour = currentDate.getUTCHours();

		const {
			page: profiles,
			isDone,
			continueCursor,
		} = await ctx.db
			.query("emotional_profiles")
			.paginate({ cursor: args.cursor ?? null, numItems: PAGE_SIZE });

		for (const profile of profiles) {
			if (!profile.typicalUsagePattern) {
				continue;
			}
			if (profile.typicalUsagePattern.dayOfWeek !== currentDay) {
				continue;
			}
			if (profile.typicalUsagePattern.hourOfDay !== currentHour) {
				continue;
			}

			if (
				profile.lastSessionAt &&
				now - profile.lastSessionAt < 12 * 60 * 60 * 1000
			) {
				continue;
			}

			if (
				await suppressionFor(
					ctx,
					{ emotionalProfileId: profile._id, intent: "pattern_nudge" },
					now
				)
			) {
				continue;
			}
			if (await reminderDueSoon(ctx, profile._id, now)) {
				continue;
			}

			await ctx.scheduler.runAfter(
				0,
				internal.ai.generateNotification.generate,
				{
					emotionalProfileId: profile._id,
					notificationType: "pattern_nudge",
					scheduledFor: now,
					triggerReason: `Pattern match: day=${currentDay} hour=${currentHour}`,
				}
			);
		}

		if (!isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.jobs.notificationTriggers.checkPatternNudge,
				{ cursor: continueCursor }
			);
		}
	},
});
