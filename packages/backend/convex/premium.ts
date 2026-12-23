import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { hasInsights } from "./compounding/insightStore";
import { applyPlusChange } from "./credits/credits";
import { startWaitingAfterPlus } from "./gifts/plusMonth";
import { requireAuth } from "./lib/auth";
import { hasPremium, PLUS_ENTITLEMENT_ID } from "./lib/premium";
import { queueKindling } from "./paths/settingUp";
import { posthog } from "./posthog";

// Mirror the component's Store / OwnershipType literal unions so the
// hook signatures satisfy EntitlementActivatedHook / *DeactivatedHook.
const storeValidator = v.union(
	v.literal("AMAZON"),
	v.literal("APP_STORE"),
	v.literal("MAC_APP_STORE"),
	v.literal("GALAXY"),
	v.literal("PADDLE"),
	v.literal("PLAY_STORE"),
	v.literal("PROMOTIONAL"),
	v.literal("RC_BILLING"),
	v.literal("ROKU"),
	v.literal("STRIPE"),
	v.literal("TEST_STORE"),
	v.literal("EXTERNAL"),
	v.literal("UNKNOWN_STORE")
);

const ownershipTypeValidator = v.union(
	v.literal("PURCHASED"),
	v.literal("FAMILY_SHARED"),
	v.literal("UNKNOWN")
);

/**
 * Reactive server truth for the client. Returns appUserId so the client passes
 * the same id to Purchases.logIn() — RC appUserId must match what the server
 * checks.
 */
export const getEntitlement = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const isPlus = await hasPremium(ctx, profile);
		return {
			appUserId: profile._id,
			isPlus,
			tier: isPlus ? ("plus" as const) : ("free" as const),
		};
	},
	returns: v.object({
		appUserId: v.id("emotional_profiles"),
		isPlus: v.boolean(),
		tier: v.union(v.literal("plus"), v.literal("free")),
	}),
});

export const checkPremiumForProfile = internalQuery({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			return false;
		}
		return await hasPremium(ctx, profile);
	},
});

export const onEntitlementActivated = internalMutation({
	args: {
		appUserId: v.string(),
		entitlementId: v.string(),
		expiresAtMs: v.optional(v.number()),
		isSandbox: v.boolean(),
		ownershipType: v.optional(ownershipTypeValidator),
		productId: v.optional(v.string()),
		purchasedAtMs: v.optional(v.number()),
		sourceEventType: v.string(),
		store: v.optional(storeValidator),
	},
	handler: async (ctx, args) => {
		if (args.entitlementId !== PLUS_ENTITLEMENT_ID) {
			return;
		}
		await posthog.capture(ctx, {
			distinctId: args.appUserId,
			event: "entitlement_activated",
			properties: {
				entitlementId: args.entitlementId,
				expiresAtMs: args.expiresAtMs,
				isSandbox: args.isSandbox,
				ownershipType: args.ownershipType,
				productId: args.productId,
				sourceEventType: args.sourceEventType,
				store: args.store,
			},
		});

		const profileId = ctx.db.normalizeId("emotional_profiles", args.appUserId);
		const profile = profileId
			? await ctx.db.get("emotional_profiles", profileId)
			: null;
		if (profile) {
			await applyPlusChange(ctx, profile._id, "started", Date.now());
		}
		if (
			profile?.firstSessionAt !== undefined &&
			!(await hasInsights(ctx, profile._id))
		) {
			await ctx.scheduler.runAfter(
				0,
				internal.ai.reflectionAgent.trigger.runOnUpgrade,
				{
					emotionalProfileId: profile._id,
				}
			);
		}
		if (!profile?.pendingKindlingSessionId) {
			return;
		}
		await ctx.db.patch("emotional_profiles", profile._id, {
			pendingKindlingSessionId: undefined,
		});
		await queueKindling(ctx, profile._id, profile.pendingKindlingSessionId, {
			bought: true,
		});
	},
});

export const onEntitlementDeactivated = internalMutation({
	args: {
		appUserId: v.string(),
		entitlementId: v.string(),
		expiresAtMs: v.optional(v.number()),
		isSandbox: v.boolean(),
		ownershipType: v.optional(ownershipTypeValidator),
		productId: v.optional(v.string()),
		purchasedAtMs: v.optional(v.number()),
		sourceEventType: v.string(),
		store: v.optional(storeValidator),
	},
	handler: async (ctx, args) => {
		if (args.entitlementId !== PLUS_ENTITLEMENT_ID) {
			return;
		}
		await posthog.capture(ctx, {
			distinctId: args.appUserId,
			event: "entitlement_expired",
			properties: {
				entitlementId: args.entitlementId,
				isSandbox: args.isSandbox,
				productId: args.productId,
				sourceEventType: args.sourceEventType,
				store: args.store,
			},
		});
		const profileId = ctx.db.normalizeId("emotional_profiles", args.appUserId);
		const profile = profileId
			? await ctx.db.get("emotional_profiles", profileId)
			: null;
		if (profile) {
			await applyPlusChange(ctx, profile._id, "ended", Date.now());
			await startWaitingAfterPlus(ctx, profile, Date.now());
		}
	},
});
