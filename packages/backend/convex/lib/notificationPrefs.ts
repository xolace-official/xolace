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
	const movedQuiet =
		"quietWindow" in partial &&
		JSON.stringify(partial.quietWindow) !==
			JSON.stringify(preferences.notifications.quietWindow);
	if (movedZone || movedQuiet) {
		await replanEventNudges(ctx, emotionalProfileId);
	}
}

export type PushFeature = "gifts" | "letters" | "pieces";

export type PushGate =
	| { open: true; notifications: NotificationPrefs }
	| {
			open: false;
			why: "account_inactive" | "notifications_off" | "feature_off";
	  };

export async function featurePushGate(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	/** Null for news with no switch of its own (a kit's review, #1196). */
	feature: PushFeature | null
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
	if (feature && notifications[feature] === false) {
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
