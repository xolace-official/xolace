/**
 * Credit packs (#968): a pack's purchased credits arrive two ways, and the
 * same store transaction is granted once whichever lands first. A store
 * refund of one arrives at the same webhook and takes them back
 * (`refunds.ts`, #969); a TRANSFER moves none.
 *
 * - `packWebhook`: RevenueCat's second webhook integration, for packs only
 *   (the `convex-revenuecat` component at /webhooks/revenuecat handles Plus).
 * - `claim`: the app calls it right after a purchase, for the caller's own
 *   RevenueCat customer, so the credits needn't wait on the webhook.
 *
 * Both grant only what RevenueCat's REST API lists for that customer
 * (`storePurchases.ts`): an owned one-time purchase of a catalogue product,
 * not a sandbox or Test Store one unless REVENUECAT_PACKS_ALLOW_SANDBOX is
 * "true" (dev and staging). The app user id is the emotional profile id.
 */
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import {
	action,
	httpAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	query,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { constantTimeEqual } from "../outreach/telegram/botApi";
import { packCredits } from "./config";
import { grantPack } from "./credits";
import { asPackRefund, refundOf } from "./refunds";
import {
	customerPurchases,
	isObject,
	type StorePurchase,
	StoreUnavailable,
	text,
} from "./storePurchases";

export const PACKS_WEBHOOK_PATH = "/webhooks/revenuecat-packs";

const DONE = 200;
const UNAUTHORIZED = 401;
const UNAVAILABLE = 503;

const sandboxAllowed = () =>
	process.env.REVENUECAT_PACKS_ALLOW_SANDBOX === "true";

/** Sandbox or Test Store, in either API's casing. */
const isSandbox = (environment: string, store: string) =>
	environment.toLowerCase() === "sandbox" ||
	store.toLowerCase() === "test_store";

/** A catalogue pack, and not a sandbox one unless this deployment allows it. */
const forThisDeployment = (e: {
	productId: string;
	environment: string;
	store: string;
}) =>
	packCredits(e.productId) !== undefined &&
	(sandboxAllowed() || !isSandbox(e.environment, e.store));

/** A listed purchase this deployment may grant. */
const grantable = (p: StorePurchase) =>
	p.status === "owned" && forThisDeployment(p);

/** A webhook body's one-time purchase, or null for anything else. */
function asPackPurchase(body: unknown) {
	const event = isObject(body) ? body.event : null;
	if (!isObject(event) || event.type !== "NON_RENEWING_PURCHASE") {
		return null;
	}
	const purchase = {
		// The last-seen id first, then the first one and every alias.
		appUserIds: [
			event.app_user_id,
			event.original_app_user_id,
			...(Array.isArray(event.aliases) ? event.aliases : []),
		].filter((id): id is string => typeof id === "string" && id !== ""),
		environment: text(event.environment),
		eventId: text(event.id),
		productId: text(event.product_id),
		store: text(event.store),
		transactionId: text(event.transaction_id),
	};
	return purchase.eventId && purchase.productId && purchase.transactionId
		? purchase
		: null;
}

/**
 * RevenueCat's pack webhook. 401 on a missing or wrong Authorization
 * header (or no secret set here); 503 when RevenueCat's REST API can't
 * answer or doesn't list the transaction for that customer yet, so it
 * retries (its retries end; the app's claim grants it too); 200 for
 * everything else, ignored, granted or refunded, so nothing settled is
 * retried. A refund isn't verified with the REST API: the header is the
 * webhook's own secret, and a refund only ever takes credits away.
 */
export const packWebhook = httpAction(async (ctx, request) => {
	const secret = process.env.REVENUECAT_PACKS_WEBHOOK_AUTH;
	const header = request.headers.get("Authorization") ?? "";
	if (!(secret && constantTimeEqual(header, secret))) {
		return new Response(null, { status: UNAUTHORIZED });
	}
	const done = () => new Response(null, { status: DONE });
	const body: unknown = await request.json().catch(() => null);
	const refund = asPackRefund(body);
	if (refund) {
		// Gated on the grant, not today's catalogue: a retired pack's refund still counts.
		if (sandboxAllowed() || !isSandbox(refund.environment, refund.store)) {
			await ctx.runMutation(internal.credits.refunds.refund, {
				eventId: refund.eventId,
				productId: refund.productId,
				transactionId: refund.transactionId,
			});
		}
		return done();
	}
	// Anything else, a TRANSFER included, moves no credits.
	const purchase = asPackPurchase(body);
	if (!(purchase && forThisDeployment(purchase))) {
		return done();
	}
	const { eventId, productId, transactionId } = purchase;
	if (await ctx.runQuery(internal.credits.packs.eventSeen, { eventId })) {
		return done();
	}
	const profileId = await ctx.runQuery(internal.credits.packs.profileOf, {
		appUserIds: purchase.appUserIds,
	});
	if (!profileId) {
		return done();
	}
	let listed: StorePurchase[];
	try {
		listed = await customerPurchases(profileId);
	} catch (error) {
		if (error instanceof StoreUnavailable) {
			console.error("[credits] pack webhook can't verify:", error.message);
			return new Response(null, { status: UNAVAILABLE });
		}
		throw error;
	}
	const match = listed.find((p) => p.transactionId === transactionId);
	if (!match) {
		return new Response(null, { status: UNAVAILABLE });
	}
	if (match.productId !== productId || !grantable(match)) {
		await ctx.runMutation(internal.credits.packs.recordEvent, {
			eventId,
			outcome: "not_grantable",
		});
		return done();
	}
	await ctx.runMutation(internal.credits.packs.grant, {
		eventId,
		productId,
		profileId,
		source: "webhook",
		transactionId,
	});
	return done();
});

/**
 * Right after a purchase in the app: grants every verified pack of the
 * caller's own RevenueCat customer not granted yet. Takes no ids: the
 * customer is the caller's profile. Returns the credits this call granted
 * (0 when the webhook got there first). Rate-limited per person, since each
 * call asks RevenueCat.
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
		let credits = 0;
		for (const p of (await customerPurchases(profileId)).filter(grantable)) {
			const granted = await ctx.runMutation(internal.credits.packs.grant, {
				productId: p.productId,
				profileId,
				source: "claim",
				transactionId: p.transactionId,
			});
			credits += granted.credits;
		}
		return { credits };
	},
	returns: v.object({ credits: v.number() }),
});

/** The claim's caller and its rate limit: a mutation, since the limiter writes. */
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

/** True once a webhook event has been handled. */
export const eventSeen = internalQuery({
	args: { eventId: v.string() },
	handler: async (ctx, { eventId }) =>
		(await ctx.db
			.query("credit_pack_events")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.first()) !== null,
	returns: v.boolean(),
});

/** The first of a webhook's app user ids that is a profile here. */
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

const outcomeValidator = v.union(
	v.literal("granted"),
	v.literal("already_granted"),
	v.literal("not_grantable")
);

const outcomeOf = ({
	fresh,
	refunded,
}: {
	fresh: boolean;
	refunded: boolean;
}): Infer<typeof outcomeValidator> => {
	if (fresh) {
		return "granted";
	}
	return refunded ? "not_grantable" : "already_granted";
};

async function recordOnce(
	ctx: MutationCtx,
	eventId: string,
	outcome: Infer<typeof outcomeValidator>
) {
	const seen = await ctx.db
		.query("credit_pack_events")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
	if (!seen) {
		await ctx.db.insert("credit_pack_events", {
			eventId,
			outcome,
			receivedAt: Date.now(),
		});
	}
}

/** Notes a webhook event handled without a grant. */
export const recordEvent = internalMutation({
	args: { eventId: v.string(), outcome: outcomeValidator },
	handler: async (ctx, { eventId, outcome }) => {
		await recordOnce(ctx, eventId, outcome);
		return null;
	},
	returns: v.null(),
});

/**
 * Grants a verified pack purchase once per store transaction, and records
 * it for a later refund (#969). A transaction already granted, to anyone,
 * grants nothing more (so a purchase RevenueCat transferred to another
 * customer can't be granted twice); neither does a transaction already
 * refunded, a catalogue miss or a profile gone.
 * Returns the credits this call granted.
 */
export const grant = internalMutation({
	args: {
		eventId: v.optional(v.string()),
		productId: v.string(),
		profileId: v.id("emotional_profiles"),
		source: v.union(v.literal("webhook"), v.literal("claim")),
		transactionId: v.string(),
	},
	handler: async (ctx, args) => {
		const credits = packCredits(args.productId);
		const profile = await ctx.db.get("emotional_profiles", args.profileId);
		const granted = await ctx.db
			.query("credit_pack_grants")
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", args.transactionId)
			)
			.first();
		// Refunded before it was ever granted (#969): never granted after.
		const refunded = (await refundOf(ctx, args.transactionId)) !== null;
		const fresh =
			credits !== undefined && profile !== null && !granted && !refunded;
		if (fresh) {
			await grantPack(ctx, {
				credits,
				productId: args.productId,
				profileId: args.profileId,
				transactionId: args.transactionId,
			});
			await ctx.db.insert("credit_pack_grants", {
				credits,
				emotionalProfileId: args.profileId,
				eventId: args.eventId,
				grantedAt: Date.now(),
				productId: args.productId,
				source: args.source,
				transactionId: args.transactionId,
			});
		}
		if (args.eventId) {
			await recordOnce(ctx, args.eventId, outcomeOf({ fresh, refunded }));
		}
		return { credits: fresh ? credits : 0 };
	},
	returns: v.object({ credits: v.number() }),
});

/**
 * Credits the caller's packs have brought, ever: the sheet waits on this
 * after a purchase, since the balance also moves when a talk settles or
 * the month refills.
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
