import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import {
	action,
	httpAction,
	internalMutation,
	internalQuery,
	query,
} from "../_generated/server";
import { giftProducts } from "../gifts/give";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { constantTimeEqual } from "../outreach/telegram/botApi";
import { packCredits } from "./config";
import { grantPack } from "./credits";
import {
	asOneTimeRefund,
	claimVerifiedPurchases,
	eventOutcomeValidator,
	type OneTimeProducts,
	recordEventOnce,
	recordPurchaseOnce,
	storeAllowedHere,
	verifiedPurchaseValidator,
	verifyWebhookPurchase,
} from "./oneTimePurchases";

export const PACKS_WEBHOOK_PATH = "/webhooks/revenuecat-packs";

const DONE = 200;
const UNAUTHORIZED = 401;
const UNAVAILABLE = 503;

const packProducts: OneTimeProducts<number, { credits: number }> = {
	catalogue: packCredits,
	isRecorded: async (ctx, transactionId) =>
		(await ctx.db
			.query("credit_pack_grants")
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", transactionId)
			)
			.first()) !== null,
	onVerified: (ctx, purchase) =>
		ctx.runMutation(internal.credits.packs.grant, purchase),
	record: async (ctx, purchase, credits) => {
		await grantPack(ctx, {
			credits,
			productId: purchase.productId,
			profileId: purchase.profileId,
			transactionId: purchase.transactionId,
		});
		await ctx.db.insert("credit_pack_grants", {
			credits,
			emotionalProfileId: purchase.profileId,
			eventId: purchase.eventId,
			grantedAt: Date.now(),
			productId: purchase.productId,
			source: purchase.source,
			transactionId: purchase.transactionId,
		});
	},
};

/**
 * RevenueCat's pack webhook. 401 on a missing or wrong Authorization
 * header (or no secret set here); 503 when RevenueCat's REST API can't
 * answer or doesn't list the transaction for that customer yet, so it
 * retries (its retries end; the app's claim grants it too); 200 for
 * everything else, ignored, granted or refunded, so nothing settled is
 * retried.
 */
export const packWebhook = httpAction(async (ctx, request) => {
	const secret = process.env.REVENUECAT_PACKS_WEBHOOK_AUTH;
	const header = request.headers.get("Authorization") ?? "";
	if (!(secret && constantTimeEqual(header, secret))) {
		return new Response(null, { status: UNAUTHORIZED });
	}
	const done = () => new Response(null, { status: DONE });
	const body: unknown = await request.json().catch(() => null);
	const refund = asOneTimeRefund(body);
	if (refund) {
		if (storeAllowedHere(refund)) {
			await ctx.runMutation(internal.credits.refunds.refund, {
				eventId: refund.eventId,
				productId: refund.productId,
				transactionId: refund.transactionId,
			});
		}
		return done();
	}
	const outcome = await verifyWebhookPurchase(ctx, body, [
		packProducts,
		giftProducts,
	]);
	return outcome === "retry"
		? new Response(null, { status: UNAVAILABLE })
		: done();
});

/**
 * Right after a purchase in the app: grants every verified pack of the
 * caller's own RevenueCat customer not granted yet. Takes no ids: the
 * customer is the caller's profile. Returns the credits this call granted
 * (0 when the webhook got there first). Rate-limited per person.
 */
export const claim = action({
	args: {},
	handler: async (ctx): Promise<{ credits: number }> => {
		const { ok, profileId } = await ctx.runMutation(
			internal.credits.packs.beginClaim,
			{}
		);
		if (!ok) {
			throw new ConvexError({
				code: ERROR_CODES.rateLimited,
				message: "Too many claims. Try again later.",
			});
		}
		const grants = await claimVerifiedPurchases(ctx, profileId, packProducts);
		return { credits: grants.reduce((sum, g) => sum + g.credits, 0) };
	},
	returns: v.object({ credits: v.number() }),
});

export const beginClaim = internalMutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const { ok } = await rateLimiter.limit(ctx, "creditPackClaim", {
			key: profile._id,
		});
		return { ok, profileId: profile._id };
	},
	returns: v.object({ ok: v.boolean(), profileId: v.id("emotional_profiles") }),
});

export const eventSeen = internalQuery({
	args: { eventId: v.string() },
	handler: async (ctx, { eventId }) =>
		(await ctx.db
			.query("credit_pack_events")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.first()) !== null,
	returns: v.boolean(),
});

export const profileOf = internalQuery({
	args: { appUserIds: v.array(v.string()) },
	handler: async (ctx, { appUserIds }) => {
		for (const appUserId of appUserIds) {
			const id = ctx.db.normalizeId("emotional_profiles", appUserId);
			if (id && (await ctx.db.get("emotional_profiles", id))) {
				return id;
			}
		}
		return null;
	},
	returns: v.union(v.null(), v.id("emotional_profiles")),
});

export const recordEvent = internalMutation({
	args: { eventId: v.string(), outcome: eventOutcomeValidator },
	handler: async (ctx, { eventId, outcome }) => {
		await recordEventOnce(ctx, eventId, outcome);
		return null;
	},
	returns: v.null(),
});

export const grant = internalMutation({
	args: verifiedPurchaseValidator,
	handler: async (ctx, args) => ({
		credits: (await recordPurchaseOnce(ctx, packProducts, args)) ?? 0,
	}),
	returns: v.object({ credits: v.number() }),
});

/**
 * Credits the caller's packs have brought, ever.
 */
export const bought = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const grants = await ctx.db
			.query("credit_pack_grants")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.collect();
		return { credits: grants.reduce((sum, g) => sum + g.credits, 0) };
	},
	returns: v.object({ credits: v.number() }),
});
