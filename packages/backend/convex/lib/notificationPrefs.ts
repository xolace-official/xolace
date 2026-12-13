import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { syncDailyQuoteSchedule } from "../dailyQuotes/schedule";
import { replanEventNudges } from "../followUps/nudgePlan";
import { requireAuth } from "./auth";

type NotificationPrefs = Doc<"preferences">["notifications"];

const preferencesOf = (
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
) =>
	ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();

/**
 * Read-merge-write for the nested `preferences.notifications` object.
 *
 * All writes to notification preferences must go through this helper to
 * avoid a `ctx.db.patch` that accidentally replaces the whole sub-object
 * with a partial — preserving every field the caller didn't touch.
 *
 * It also keeps the daily quote push's schedule (`daily_quote_pushes`) in
 * step when the setting or the time zone changes (B19).
 */
export async function updateNotificationPrefs(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	partial: Partial<NotificationPrefs>
): Promise<void> {
	const preferences = await preferencesOf(ctx, emotionalProfileId);
	if (!preferences) {
		return;
	}

	const notifications = { ...preferences.notifications, ...partial };
	await ctx.db.patch("preferences", preferences._id, { notifications });

	const movedZone =
		"timezone" in partial &&
		partial.timezone !== preferences.notifications.timezone;
	if ("dailyQuote" in partial || movedZone) {
		await syncDailyQuoteSchedule(ctx, emotionalProfileId, notifications);
	}
	// An event-anchored follow-up nudges at 10:00 their time, past their
	// quiet window (#1110): either moving moves it.
	const movedQuiet =
		"quietWindow" in partial &&
		JSON.stringify(partial.quietWindow) !==
			JSON.stringify(preferences.notifications.quietWindow);
	if (movedZone || movedQuiet) {
		await replanEventNudges(ctx, emotionalProfileId);
	}
}

/**
 * The features with a push switch of their own in `preferences.notifications`.
 * Absent means on.
 */
export type PushFeature = "gifts" | "letters" | "pieces";

/**
 * Whether one feature's push may reach someone now. When it may, it carries
 * their notification settings for the caller's own checks (quiet hours).
 */
export type PushGate =
	| { open: true; notifications: NotificationPrefs }
	| {
			open: false;
			/** An account on its way out or suspended, the main switch, or the feature's. */
			why: "account_inactive" | "notifications_off" | "feature_off";
	  };

/**
 * The checks every feature push makes before it goes: an active account, the
 * main switch on and the feature's own switch not off. Quiet hours stay the
 * caller's: letters and gifts wait them out, pieces don't.
 */
export async function featurePushGate(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	feature: PushFeature
): Promise<PushGate> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	if (user?.accountStatus !== "active") {
		return { open: false, why: "account_inactive" };
	}
	const notifications = (await preferencesOf(ctx, emotionalProfileId))
		?.notifications;
	if (!notifications?.enabled) {
		return { open: false, why: "notifications_off" };
	}
	if (notifications[feature] === false) {
		return { open: false, why: "feature_off" };
	}
	return { notifications, open: true };
}

/**
 * A feature's push switch for the app: `getPush` (on until turned off) and
 * `setPush`. Each feature exports both from its own `settings.ts`, so the
 * API paths (`api.<feature>.settings.getPush`) stay where shipped apps call them.
 */
export function pushSwitch(feature: PushFeature) {
	return {
		getPush: query({
			args: {},
			handler: async (ctx) => {
				const { profile } = await requireAuth(ctx);
				const preferences = await preferencesOf(ctx, profile._id);
				return preferences?.notifications[feature] !== false;
			},
			returns: v.boolean(),
		}),
		setPush: mutation({
			args: { on: v.boolean() },
			handler: async (ctx, args) => {
				const { profile } = await requireAuth(ctx);
				// Every account gets a preferences row at sign-up; none means a broken
				// account, and a switch that silently does nothing would hide it.
				if (!(await preferencesOf(ctx, profile._id))) {
					throw new ConvexError({
						code: "preferences_not_found",
						message: "Preferences not found",
					});
				}
				await updateNotificationPrefs(ctx, profile._id, {
					[feature]: args.on,
				});
				return null;
			},
			returns: v.null(),
		}),
	};
}
