/**
 * One-time store purchases (#1023): what every product family sold as a
 * one-time purchase shares. Credit packs (#968) are the first family; gifts
 * (#1022) plug in their own. A family brings a catalogue and its own step
 * for a verified purchase; this module verifies the purchase and records
 * each store transaction once, whichever lands first: RevenueCat's pack
 * webhook or the app's claim right after the purchase.
 *
 * A purchase is verified when RevenueCat's REST API (`storePurchases.ts`)
 * lists it for that customer as an owned one-time purchase of a product in
 * the family's catalogue, and not a RevenueCat Test Store one unless
 * REVENUECAT_ALLOW_TEST_STORE is "true" (dev and staging). App Store and
 * Play sandbox purchases count everywhere, prod included (`storeAllowedHere`).
 * The app user id is the emotional profile id.
 *
 * Every family shares the one webhook integration (`packs.packWebhook`), its
 * event log (`credit_pack_events`, through `credits.packs.eventSeen` and
 * `recordEvent`) and the refund log (`credit_pack_refunds`): their names
 * predate gifts. A refund is detected here (`asOneTimeRefund`); what it takes
 * back is each family's own (`refunds.ts` for packs, `gifts/refunds.ts` for
 * credit gifts), and `refunds.ts` logs each one.
 */
import { type Infer, type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { refundOf } from "./refunds";
import {
	customerPurchases,
	isObject,
	type StorePurchase,
	StoreUnavailable,
	text,
} from "./storePurchases";

/** A purchase this deployment verified, as a family's step receives it. */
export const verifiedPurchaseValidator = {
	/** The webhook event that verified it; absent when the claim did. */
	eventId: v.optional(v.string()),
	/** The store product identifier, e.g. "xolace_credits_240". */
	productId: v.string(),
	profileId: v.id("emotional_profiles"),
	source: v.union(v.literal("webhook"), v.literal("claim")),
	/** The store's transaction id: the key a purchase is recorded once by. */
	transactionId: v.string(),
};

export type VerifiedPurchase = ObjectType<typeof verifiedPurchaseValidator>;

/**
 * A product family sold as one-time purchases. The catalogue and `onVerified`
 * run in an action (the webhook, the claim); `isRecorded` and `record` run
 * inside the family's own mutation, through `recordPurchaseOnce`.
 */
export interface OneTimeProducts<Entry, Result> {
	/** The family's entry for one of its store product ids; undefined for any other. */
	catalogue: (productId: string) => Entry | undefined;
	/** True once the family has recorded this store transaction, for anyone. */
	isRecorded: (ctx: QueryCtx, transactionId: string) => Promise<boolean>;
	/**
	 * Hands a verified purchase to the family's mutation, which records it
	 * with `recordPurchaseOnce`. Resolves to what that call recorded.
	 */
	onVerified: (ctx: ActionCtx, purchase: VerifiedPurchase) => Promise<Result>;
	/** Records a fresh transaction: the family's grant and its own row. */
	record: (
		ctx: MutationCtx,
		purchase: VerifiedPurchase,
		entry: Entry
	) => Promise<void>;
}

/** What the webhook and the claim need of a family. */
type Verifiable<Result> = Pick<
	OneTimeProducts<unknown, Result>,
	"catalogue" | "onVerified"
>;

/** How a webhook event was settled, as `credit_pack_events` keeps it. */
export const eventOutcomeValidator = v.union(
	v.literal("granted"),
	v.literal("already_granted"),
	v.literal("not_grantable")
);

const testStoreAllowed = () =>
	process.env.REVENUECAT_ALLOW_TEST_STORE === "true";

/** RevenueCat's Test Store, in either API's casing. */
const isTestStore = (store: string) => store.toLowerCase() === "test_store";

/**
 * Not a Test Store purchase, unless this deployment allows them. A Test
 * Store purchase is free to anyone holding a Test Store API key, so prod
 * never takes one. An App Store or Play sandbox purchase counts everywhere:
 * only TestFlight and Play test builds and the stores' own reviewers can
 * make one, and App Review buys with sandbox accounts against prod.
 */
export const storeAllowedHere = (e: { store: string }) =>
	testStoreAllowed() || !isTestStore(e.store);

/** One of the family's products, from a store this deployment allows. */
const forThisDeployment = (
	family: Verifiable<unknown>,
	e: { productId: string; store: string }
) => family.catalogue(e.productId) !== undefined && storeAllowedHere(e);

/** A listed purchase the family may record here. */
const grantable = (family: Verifiable<unknown>, p: StorePurchase) =>
	p.status === "owned" && forThisDeployment(family, p);

/** A webhook body's one-time purchase, or null for anything else. */
function asOneTimePurchase(body: unknown) {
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
		eventId: text(event.id),
		productId: text(event.product_id),
		store: text(event.store),
		transactionId: text(event.transaction_id),
	};
	return purchase.eventId && purchase.productId && purchase.transactionId
		? purchase
		: null;
}

/** `cancel_reason`s only a subscription can have: never a one-time refund. */
const SUBSCRIPTION_ONLY_REASONS = new Set([
	"UNSUBSCRIBE",
	"COMMITMENT_UNSUBSCRIBE",
	"BILLING_ERROR",
	"PRICE_INCREASE",
	"SUBSCRIPTION_PAUSED",
]);

/**
 * A webhook body's refund of a one-time purchase, or null for anything else
 * (#969). RevenueCat sends one as a CANCELLATION; a one-time purchase can't
 * be unsubscribed, so every CANCELLATION but the subscription-only reasons
 * is a refund or a revocation. Its `transaction_id` is the store transaction
 * the purchase was recorded by. Says nothing of the catalogue: a retired
 * product's refund still counts.
 */
export function asOneTimeRefund(body: unknown) {
	const event = isObject(body) ? body.event : null;
	if (
		!isObject(event) ||
		event.type !== "CANCELLATION" ||
		SUBSCRIPTION_ONLY_REASONS.has(text(event.cancel_reason))
	) {
		return null;
	}
	const refund = {
		eventId: text(event.id),
		productId: text(event.product_id),
		store: text(event.store),
		transactionId:
			text(event.transaction_id) || text(event.original_transaction_id),
	};
	return refund.eventId && refund.productId && refund.transactionId
		? refund
		: null;
}

/**
 * The webhook's one-time purchase, verified and handed to the family whose
 * catalogue has it. "retry" when RevenueCat's REST API can't answer or
 * doesn't list the transaction for that customer yet (its retries end; the
 * app's claim records it too); "done" for everything else: not a purchase,
 * no family's, Test Store here, already seen, no profile, not grantable, or
 * recorded.
 */
export async function verifyWebhookPurchase(
	ctx: ActionCtx,
	body: unknown,
	families: readonly Verifiable<unknown>[]
): Promise<"done" | "retry"> {
	const purchase = asOneTimePurchase(body);
	const family = purchase
		? families.find((f) => forThisDeployment(f, purchase))
		: undefined;
	if (!(purchase && family)) {
		return "done";
	}
	const { eventId, productId, transactionId } = purchase;
	if (await ctx.runQuery(internal.credits.packs.eventSeen, { eventId })) {
		return "done";
	}
	const profileId: Id<"emotional_profiles"> | null = await ctx.runQuery(
		internal.credits.packs.profileOf,
		{ appUserIds: purchase.appUserIds }
	);
	if (!profileId) {
		return "done";
	}
	let listed: StorePurchase[];
	try {
		listed = await customerPurchases(profileId);
	} catch (error) {
		if (error instanceof StoreUnavailable) {
			console.error("[credits] pack webhook can't verify:", error.message);
			return "retry";
		}
		throw error;
	}
	const match = listed.find((p) => p.transactionId === transactionId);
	if (!match) {
		return "retry";
	}
	if (match.productId !== productId || !grantable(family, match)) {
		await ctx.runMutation(internal.credits.packs.recordEvent, {
			eventId,
			outcome: "not_grantable",
		});
		return "done";
	}
	await family.onVerified(ctx, {
		eventId,
		productId,
		profileId,
		source: "webhook",
		transactionId,
	});
	return "done";
}

/**
 * Hands every verified purchase of the family that RevenueCat lists for
 * `profileId` to its step, recorded or not (the step records each once).
 * The caller has made sure `profileId` is the signed-in caller's own.
 * Throws `StoreUnavailable` when RevenueCat can't answer.
 */
export async function claimVerifiedPurchases<Result>(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	family: Verifiable<Result>
): Promise<Result[]> {
	const results: Result[] = [];
	for (const p of await customerPurchases(profileId)) {
		if (grantable(family, p)) {
			results.push(
				await family.onVerified(ctx, {
					productId: p.productId,
					profileId,
					source: "claim",
					transactionId: p.transactionId,
				})
			);
		}
	}
	return results;
}

/** Notes how a webhook event was settled, once per event. */
export async function recordEventOnce(
	ctx: MutationCtx,
	eventId: string,
	outcome: Infer<typeof eventOutcomeValidator>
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

const outcomeOf = ({
	fresh,
	refunded,
}: {
	fresh: boolean;
	refunded: boolean;
}): Infer<typeof eventOutcomeValidator> => {
	if (fresh) {
		return "granted";
	}
	return refunded ? "not_grantable" : "already_granted";
};

/**
 * Records a verified purchase once per store transaction, inside the
 * family's mutation, and notes the webhook event that brought it. A
 * transaction the family recorded already, for anyone (so a purchase
 * RevenueCat transferred to another customer can't be recorded twice),
 * records nothing more; neither does one already refunded (#969), a
 * catalogue miss or a profile gone. Returns the catalogue entry when this
 * call recorded it, else undefined.
 */
export async function recordPurchaseOnce<Entry>(
	ctx: MutationCtx,
	family: Pick<
		OneTimeProducts<Entry, unknown>,
		"catalogue" | "isRecorded" | "record"
	>,
	purchase: VerifiedPurchase
): Promise<Entry | undefined> {
	const entry = family.catalogue(purchase.productId);
	const profile = await ctx.db.get("emotional_profiles", purchase.profileId);
	const recorded = await family.isRecorded(ctx, purchase.transactionId);
	// Refunded before it was ever recorded (#969): never recorded after.
	const refunded = (await refundOf(ctx, purchase.transactionId)) !== null;
	const fresh =
		entry !== undefined && profile !== null && !recorded && !refunded;
	if (fresh) {
		await family.record(ctx, purchase, entry);
	}
	if (purchase.eventId) {
		await recordEventOnce(
			ctx,
			purchase.eventId,
			outcomeOf({ fresh, refunded })
		);
	}
	return fresh ? entry : undefined;
}
