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

export const record = internalMutation({
	args: verifiedPurchaseValidator,
	handler: async (ctx, args) =>
		(await recordPurchaseOnce(ctx, probeProducts, args)) ?? null,
	returns: v.union(v.null(), v.string()),
});

export const webhook = internalAction({
	args: { body: v.any() },
	handler: (ctx, { body }) => verifyWebhookPurchase(ctx, body, [probeProducts]),
	returns: v.union(v.literal("done"), v.literal("retry")),
});

export const claim = internalAction({
	args: { profileId: v.id("emotional_profiles") },
	handler: (ctx, { profileId }) =>
		claimVerifiedPurchases(ctx, profileId, probeProducts),
	returns: v.array(v.union(v.null(), v.string())),
});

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
