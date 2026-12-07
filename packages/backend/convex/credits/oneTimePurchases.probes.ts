/**
 * Test-only: a second one-time product family (#1023), standing in for
 * gifts, run through the seam in `oneTimePurchases.ts` with no pack code.
 * The double-dot name keeps this file out of every Convex deploy and out of
 * `_generated/api`, so tests reach these with
 * `makeFunctionReference("credits/oneTimePurchases.probes:<name>")`.
 *
 * Its one product is "xolace_probe_thing". Having no table of its own, it
 * records a transaction as a `credit_pack_events` row whose event id is
 * `probe:<transactionId>:<profileId>`: per test backend, and rolled back
 * with its mutation like a real record.
 */
import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import {
	claimVerifiedPurchases,
	type OneTimeProducts,
	recordPurchaseOnce,
	type VerifiedPurchase,
	verifiedPurchaseValidator,
	verifyWebhookPurchase,
} from "./oneTimePurchases";

const THING = "xolace_probe_thing";
const key = (transactionId: string) => `probe:${transactionId}`;

/** Who the probe recorded a transaction for, as `probe:<txn>:<profile>`. */
const recordOf = (ctx: QueryCtx, transactionId: string) =>
	ctx.db
		.query("credit_pack_events")
		.withIndex("by_eventId", (q) =>
			q
				.gte("eventId", `${key(transactionId)}:`)
				.lt("eventId", `${key(transactionId)};`)
		)
		.first();

const recordRef = makeFunctionReference<
	"mutation",
	VerifiedPurchase,
	string | null
>("credits/oneTimePurchases.probes:record");

const probeProducts: OneTimeProducts<string, string | null> = {
	catalogue: (productId) => (productId === THING ? "thing" : undefined),
	isRecorded: async (ctx, transactionId) =>
		(await recordOf(ctx, transactionId)) !== null,
	onVerified: (ctx, purchase) => ctx.runMutation(recordRef, purchase),
	record: async (ctx, purchase) => {
		await ctx.db.insert("credit_pack_events", {
			eventId: `${key(purchase.transactionId)}:${purchase.profileId}`,
			outcome: "granted",
			receivedAt: Date.now(),
		});
	},
};

/** The family's step: the entry when this call recorded it, else null. */
export const record = internalMutation({
	args: verifiedPurchaseValidator,
	handler: async (ctx, args) =>
		(await recordPurchaseOnce(ctx, probeProducts, args)) ?? null,
	returns: v.union(v.null(), v.string()),
});

/** The pack webhook's purchase path, with only the probe family in it. */
export const webhook = internalAction({
	args: { body: v.any() },
	handler: (ctx, { body }) => verifyWebhookPurchase(ctx, body, [probeProducts]),
	returns: v.union(v.literal("done"), v.literal("retry")),
});

/** The claim's path for the probe family. */
export const claim = internalAction({
	args: { profileId: v.id("emotional_profiles") },
	handler: (ctx, { profileId }) =>
		claimVerifiedPurchases(ctx, profileId, probeProducts),
	returns: v.array(v.union(v.null(), v.string())),
});

/** The profile the probe recorded a transaction for, or null. */
export const recordedFor = internalQuery({
	args: { transactionId: v.string() },
	handler: async (ctx, { transactionId }) => {
		const row = await recordOf(ctx, transactionId);
		return row
			? ctx.db.normalizeId(
					"emotional_profiles",
					row.eventId.slice(key(transactionId).length + 1)
				)
			: null;
	},
	returns: v.union(v.null(), v.id("emotional_profiles")),
});
