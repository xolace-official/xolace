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

export const verifiedPurchaseValidator = {
	eventId: v.optional(v.string()),
	/** The store product identifier, e.g. "xolace_credits_240". */
	productId: v.string(),
	profileId: v.id("emotional_profiles"),
	source: v.union(v.literal("webhook"), v.literal("claim")),
	transactionId: v.string(),
};

export type VerifiedPurchase = ObjectType<typeof verifiedPurchaseValidator>;

export interface OneTimeProducts<Entry, Result> {
	catalogue: (productId: string) => Entry | undefined;
	isRecorded: (ctx: QueryCtx, transactionId: string) => Promise<boolean>;
	onVerified: (ctx: ActionCtx, purchase: VerifiedPurchase) => Promise<Result>;
	record: (
		ctx: MutationCtx,
		purchase: VerifiedPurchase,
		entry: Entry
	) => Promise<void>;
}

type Verifiable<Result> = Pick<
	OneTimeProducts<unknown, Result>,
	"catalogue" | "onVerified"
>;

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

const forThisDeployment = (
	family: Verifiable<unknown>,
	e: { productId: string; store: string }
) => family.catalogue(e.productId) !== undefined && storeAllowedHere(e);

const grantable = (family: Verifiable<unknown>, p: StorePurchase) =>
	p.status === "owned" && forThisDeployment(family, p);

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

const SUBSCRIPTION_ONLY_REASONS = new Set([
	"UNSUBSCRIBE",
	"COMMITMENT_UNSUBSCRIBE",
	"BILLING_ERROR",
	"PRICE_INCREASE",
	"SUBSCRIPTION_PAUSED",
]);

/**
 * A webhook body's refund of a one-time purchase, or null for anything else.
 * RevenueCat sends one as a CANCELLATION. Its `transaction_id` is the store transaction
 * the purchase was recorded by.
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
