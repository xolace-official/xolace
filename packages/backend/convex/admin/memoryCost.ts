/**
 * Admin's read of the memory cost ledger (#1076): one user's memory cost
 * per month, and everyone's by tier, feature and model, for the free-tier
 * cost review (ADR 0011). Read-only. Every function is an admin function:
 * Convex refuses anyone without the admin role.
 *
 * Costs are integer nanodollars ($1 = 1,000,000,000). Months are UTC; the
 * tier is the person's at the call. Counts start when the ledger shipped.
 */
import { v } from "convex/values";
import { monthsBack } from "../credits/usage";
import { adminQuery } from "../lib/adminAuth";
import { memoryCostFor, memoryCostTotals } from "../memory/costLedger";
import { memoryCostFeatureValidator } from "../memory/costPrices";
import { profileFor } from "./credits";

/** Months a read covers by default, and at most. */
const DEFAULT_MONTHS = 6;
const MAX_MONTHS = 24;

const monthsAsked = (now: number, months: number | undefined) => {
	const asked = Number.isFinite(months)
		? Math.floor(months ?? 0)
		: DEFAULT_MONTHS;
	return monthsBack(now, Math.max(1, Math.min(MAX_MONTHS, asked)));
};

const tierValidator = v.union(v.literal("free"), v.literal("plus"));
const countsFields = {
	calls: v.number(),
	costNanos: v.number(),
	inputTokens: v.number(),
	outputTokens: v.number(),
};
const rowValidator = v.object({
	...countsFields,
	feature: memoryCostFeatureValidator,
	model: v.string(),
	tier: tierValidator,
});

/**
 * One user's memory cost for the last `months` UTC months (6 by default, at
 * most 24), newest first, only months with calls: the month's total and a
 * row per tier, feature and model. `lookup` is a profile id or a Clerk user
 * id; null when it names no one. `now` comes from the admin's browser.
 */
export const userMemoryCost = adminQuery({
	args: { lookup: v.string(), months: v.optional(v.number()), now: v.number() },
	handler: async (ctx, args) => {
		const lookup = args.lookup.trim();
		if (lookup.length === 0) {
			return null;
		}
		const found = await profileFor(ctx, ctx.identity.issuer, lookup);
		if (!found) {
			return null;
		}
		return {
			months: await memoryCostFor(
				ctx,
				found.profile._id,
				monthsAsked(args.now, args.months)
			),
			profileId: found.profile._id,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			months: v.array(
				v.object({
					...countsFields,
					month: v.string(),
					rows: v.array(rowValidator),
				})
			),
			profileId: v.id("emotional_profiles"),
		})
	),
});

/**
 * Everyone's memory cost for the last `months` UTC months (6 by default, at
 * most 24), newest first: a row per month, tier, feature and model with any
 * calls. Sum rows for totals by tier or by feature. Users who were wiped or
 * deleted stay in it. `now` comes from the admin's browser.
 */
export const memoryCostByTierAndFeature = adminQuery({
	args: { months: v.optional(v.number()), now: v.number() },
	handler: async (ctx, args) =>
		await memoryCostTotals(ctx, monthsAsked(args.now, args.months)),
	returns: v.array(
		v.object({
			...countsFields,
			feature: memoryCostFeatureValidator,
			model: v.string(),
			month: v.string(),
			tier: tierValidator,
		})
	),
});
