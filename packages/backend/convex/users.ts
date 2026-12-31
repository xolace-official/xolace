import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { awardAchievement } from "./achievements/award";
import { askAtSignIn, askAtSignUp } from "./chat/moderation/returning";
import { clerkDeletionInFlight } from "./jobs/clerkUserDeletion";
import { rankInsert } from "./lib/aggregates";
import { requireAuth } from "./lib/auth";
import { generateDisplayName } from "./lib/displayName";
import { forgetPreviewCredentials } from "./lib/pushNotifications";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { rateLimiter } from "./lib/rateLimits";
import { preferencesDocValidator } from "./lib/validators";
import { scheduleWelcome } from "./outreach/welcome";
import { retireLines } from "./reflections/lineSource";
import schema from "./schema";
import { streakState } from "./streaks/state";

const userDocValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("users"),
	accountStatus: v.union(
		v.literal("active"),
		v.literal("suspended"),
		v.literal("deleted"),
		v.literal("purging")
	),
	authProvider: v.union(
		v.literal("apple"),
		v.literal("google"),
		v.literal("email")
	),
	authProviderAccountId: v.string(),
	createdAt: v.number(),
	deletionRequestedAt: v.optional(v.number()),
	emotionalProfileId: v.id("emotional_profiles"),
	isXolacer: v.optional(v.boolean()),
	tokenIdentifier: v.string(),
	updatedAt: v.number(),
});

const profileDocValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("emotional_profiles"),
	...schema.tables.emotional_profiles.validator.fields,
});

const intakeResponseDocValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("intake_responses"),
	...schema.tables.intake_responses.validator.fields,
});

/**
 * Idempotent onboarding: find existing user by tokenIdentifier
 * or create user + emotional_profile + preferences + initial consent.
 */
export const getOrCreate = mutation({
	args: {
		authProvider: v.union(
			v.literal("apple"),
			v.literal("google"),
			v.literal("email")
		),
		// DEPRECATED(remove-after: app >= next shipped build): the server now stores
		// identity.subject (the verified Clerk user id) instead of this client arg,
		// which was untrusted and — on sign-in, where the client had no createdUserId
		// — a hardcoded placeholder string. Optional; value ignored.
		/** @deprecated server stores identity.subject; value ignored */
		authProviderAccountId: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		console.log("getOrCreate", args);
		const identity = await ctx.auth.getUserIdentity();

		if (!identity) {
			console.log("getOrCreate-error: not authenticated");
			throw new Error("Not authenticated");
		}

		const existingUser = await ctx.db
			.query("users")
			.withIndex("by_token", (q) =>
				q.eq("tokenIdentifier", identity.tokenIdentifier)
			)
			.unique();

		if (existingUser) {
			if (
				existingUser.accountStatus === "deleted" ||
				existingUser.accountStatus === "purging"
			) {
				await ctx.db.patch("users", existingUser._id, {
					accountStatus: "active",
					deletionRequestedAt: undefined,
					updatedAt: Date.now(),
				});
				// Idempotent: Stream no-ops adding an id that's already a
				// member.
				await ctx.scheduler.runAfter(
					0,
					internal.streamSetup.addToXolaceChannel,
					{
						profileId: existingUser.emotionalProfileId,
					}
				);
			}
			await askAtSignIn(ctx, existingUser);
			return existingUser._id;
		}

		if (await clerkDeletionInFlight(ctx, identity.tokenIdentifier)) {
			throw new ConvexError({
				code: "account_deleting",
				message: "This account is still being deleted",
			});
		}

		const now = Date.now();

		const profileId = await ctx.db.insert("emotional_profiles", {
			achievementsBackfilledAt: now,
			createdAt: now,
			currentStreak: 0,
			dominantEmotionTags: [],
			onboardingComplete: false,
			sessionCount: 0,
			updatedAt: now,
		});
		await rankInsert(ctx, profileId);
		await awardAchievement(ctx, profileId, "joined", now);

		await ctx.db.insert("preferences", {
			avatarId: "default",
			contributeByDefault: false,
			dataRetentionPreference: "indefinite",
			displayName: generateDisplayName(),
			emotionalProfileId: profileId,
			mirrorTone: "adaptive",
			motionPreference: "system",
			notifications: {
				enabled: false,
				gentleReturn: false,
				milestone: false,
				patternNudge: false,
			},
			preferredInputType: "text",
			reducedMotion: false,
			theme: "system",
		});

		const userId = await ctx.db.insert("users", {
			accountStatus: "active",
			authProvider: args.authProvider,
			authProviderAccountId: identity.subject,
			createdAt: now,
			emotionalProfileId: profileId,
			tokenIdentifier: identity.tokenIdentifier,
			updatedAt: now,
		});
		await askAtSignUp(ctx, { _id: userId, emotionalProfileId: profileId });

		const consentTypes = [
			"reflection_pool_contribution",
			"nudge_delivery",
			"pattern_analysis",
		] as const;

		for (const consentType of consentTypes) {
			await ctx.db.insert("consent_records", {
				consentLanguageVersion: "1.0",
				consentType,
				createdAt: now,
				emotionalProfileId: profileId,
				grantedAt: now,
				status: "granted",
			});
		}

		await ctx.scheduler.runAfter(0, internal.streamSetup.addToXolaceChannel, {
			profileId,
		});
		await scheduleWelcome(ctx, profileId);

		return userId;
	},
	returns: v.id("users"),
});

/**
 * Return the current authenticated user document.
 */
export const getCurrent = query({
	args: {},
	handler: async (ctx) => {
		const { user } = await requireAuth(ctx);
		return user;
	},
	returns: userDocValidator,
});

/**
 * Who is signed in, for the CLI and desktop to confirm a login worked. Narrow
 * on purpose: no token identifier or Clerk ids. Throws `user_not_found` for a
 * Clerk account that never onboarded on mobile or web.
 */
export const getMe = query({
	args: {},
	handler: async (ctx) => {
		const { user, profile } = await requireAuth(ctx);
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		return {
			createdAt: user.createdAt,
			displayName: preferences?.displayName ?? null,
			isXolacer: user.isXolacer ?? false,
			userId: user._id,
		};
	},
	returns: v.object({
		createdAt: v.number(),
		displayName: v.union(v.string(), v.null()),
		isXolacer: v.boolean(),
		userId: v.id("users"),
	}),
});

/**
 * @deprecated Only the old session end's reach feedback card read it; the
 * redesigned session end shows no card.
 */
// DEPRECATED(remove-after: app >= first version with the redesigned session end (S3)): Only the old session end's reach feedback card read it; the redesigned session end shows no card.
export const getSessionCount = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		return profile.sessionCount;
	},
	returns: v.number(),
});

/**
 * App open: return user + profile + preferences in one call.
 */
export const getFullContext = query({
	args: {
		day: v.optional(v.string()),
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { user, profile } = await requireAuth(ctx);

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		let hasPendingFollowUp = false;
		for (const status of ["pending", "ready", "shown"] as const) {
			const card = await ctx.db
				.query("follow_up_cards")
				.withIndex("by_profile_status", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("status", status)
				)
				.first();
			if (card) {
				hasPendingFollowUp = true;
				break;
			}
		}

		const intake = await ctx.db
			.query("intake_responses")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		const { streak, revive } = await streakState(
			ctx,
			profile,
			clientNow(args.now)
		);

		return {
			hasPendingFollowUp,
			intake,
			preferences,
			profile,
			reviveStreak: revive?.streak,
			streak,
			user,
		};
	},
	returns: v.object({
		hasPendingFollowUp: v.boolean(),
		intake: v.union(intakeResponseDocValidator, v.null()),
		preferences: v.union(preferencesDocValidator, v.null()),
		profile: profileDocValidator,
		reviveStreak: v.optional(v.number()),
		streak: v.number(),
		user: userDocValidator,
	}),
});

/**
 * Soft-delete: set accountStatus to "deleted" and record timestamp.
 * A background job will purge associated data.
 */
export const requestDeletion = mutation({
	args: {},
	handler: async (ctx) => {
		const { profile, user } = await requireAuth(ctx);

		await ctx.db.patch("users", user._id, {
			accountStatus: "deleted",
			deletionRequestedAt: Date.now(),
			updatedAt: Date.now(),
		});
		// Signing in again before the purge brings the account back, but not these.
		await forgetPreviewCredentials(ctx, profile._id);
		await retireLines(ctx, profile._id);

		return null;
	},
	returns: v.null(),
});

/**
 * Wipe all user content (sessions, reflections, emotional history) while
 * keeping the account, profile shell, preferences, and consent records intact.
 *
 * Idempotent: repeated calls while a wipe is in progress are no-ops.
 */
export const requestDataWipe = mutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		if (profile.dataWipeInProgress) {
			return null;
		}

		const { ok } = await rateLimiter.limit(ctx, "dataWipe", {
			key: profile._id,
		});
		if (!ok) {
			throw new Error("Data wipe can only be requested once every 7 days");
		}

		await ctx.db.patch("emotional_profiles", profile._id, {
			dataWipeInProgress: true,
			erasedAt: Date.now(),
		});

		await ctx.scheduler.runAfter(0, internal.jobs.dataWipe.wipe, {
			emotionalProfileId: profile._id,
		});

		return null;
	},
	returns: v.null(),
});
