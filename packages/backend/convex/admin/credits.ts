/**
 * Admin's credits tools (#971): look at one user's credits, list the users
 * flagged for repeated pack refunds, grant goodwill credits, and read
 * monthly talk usage per tier with its estimated cost. Every function is an
 * admin function: Convex refuses anyone without the admin role.
 *
 * Reads and writes the ledger only through `credits/credits.ts`; usage
 * comes from the rollup `credits/usage.ts` keeps as talks settle.
 */
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { activityEntry, recentActivity } from "../credits/activity";
import {
	TALK_COST_PER_MINUTE_USD,
	TALK_COST_PER_TALK_USD,
} from "../credits/config";
import {
	grantGoodwill as grantGoodwillCredits,
	readCredits,
} from "../credits/credits";
import { refundsAskedBy } from "../credits/refunds";
import { monthsBack, usageFor } from "../credits/usage";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { getTier } from "../lib/premium";
import { GOODWILL_MAX_CREDITS, GOODWILL_REASON_MAX_CHARS } from "../lib/shared";

/** The admin form's request id: a UUID fits with room. */
const REQUEST_ID_MAX_CHARS = 100;

/** Bad input from the admin form: no `ERROR_CODES` entry fits an admin-only refusal. */
const invalid = (message: string) =>
	new ConvexError({ code: "invalid_args", message });

/**
 * Grants `credits` purchased credits to a user as goodwill: they never
 * expire, survive Plus starting or ending, and show in the user's activity
 * as a goodwill grant. Needs a reason (trimmed, 1–500 characters) and a
 * whole number of credits from 1 to 3,600.
 *
 * Writes the audit row first (who, whom, how many, why), then the ledger
 * grant keyed by that row, so each row grants once. `requestId` is the
 * form's id for one submit: sent again (a double click, a retry after a
 * lost response), it grants nothing and returns the first grant with
 * `duplicate: true`.
 */
export const grantGoodwill = adminMutation({
	args: {
		credits: v.number(),
		profileId: v.id("emotional_profiles"),
		reason: v.string(),
		requestId: v.string(),
	},
	handler: async (ctx, args) => {
		const reason = args.reason.trim();
		if (reason.length === 0) {
			throw invalid("A goodwill grant needs a reason");
		}
		if (reason.length > GOODWILL_REASON_MAX_CHARS) {
			throw invalid(
				`Keep the reason to ${GOODWILL_REASON_MAX_CHARS} characters`
			);
		}
		if (
			!Number.isInteger(args.credits) ||
			args.credits < 1 ||
			args.credits > GOODWILL_MAX_CREDITS
		) {
			throw invalid(
				`Grant a whole number of credits from 1 to ${GOODWILL_MAX_CREDITS}`
			);
		}
		const requestId = args.requestId.trim();
		if (requestId.length === 0 || requestId.length > REQUEST_ID_MAX_CHARS) {
			throw invalid("The grant needs a request id");
		}

		const earlier = await ctx.db
			.query("credit_goodwill_grants")
			.withIndex("by_requestId", (q) => q.eq("requestId", requestId))
			.first();
		if (earlier) {
			if (earlier.emotionalProfileId !== args.profileId) {
				throw invalid("That request id already granted to someone else");
			}
			return { duplicate: true, grantId: earlier._id };
		}
		if (!(await ctx.db.get("emotional_profiles", args.profileId))) {
			throw invalid("No profile with that id");
		}

		const grantId = await ctx.db.insert("credit_goodwill_grants", {
			adminClerkUserId: ctx.identity.subject,
			createdAt: Date.now(),
			credits: args.credits,
			emotionalProfileId: args.profileId,
			reason,
			requestId,
		});
		await grantGoodwillCredits(ctx, {
			credits: args.credits,
			grantId,
			profileId: args.profileId,
		});
		return { duplicate: false, grantId };
	},
	returns: v.object({
		duplicate: v.boolean(),
		grantId: v.id("credit_goodwill_grants"),
	}),
});

/** Entries of each list on a user's credits view, newest first. */
const VIEW_LIST_LIMIT = 50;

/**
 * The profile a lookup names: a profile id as it is, else a Clerk user id
 * (`user_…`) from the admin's own Clerk instance, as `admin/outreachView`
 * finds one. Never an email: Xolace keeps none (ADR 0004); staff find the
 * Clerk id by email in the Clerk dashboard. Both through an index.
 */
export async function profileFor(
	ctx: QueryCtx,
	issuer: string,
	lookup: string
): Promise<{
	clerkUserId?: string;
	profile: Doc<"emotional_profiles">;
} | null> {
	const asProfileId = ctx.db.normalizeId("emotional_profiles", lookup);
	if (asProfileId) {
		const profile = await ctx.db.get("emotional_profiles", asProfileId);
		return profile && { profile };
	}
	const user = await ctx.db
		.query("users")
		.withIndex("by_token", (q) =>
			q.eq("tokenIdentifier", `${issuer}|${lookup}`)
		)
		.unique();
	const profile =
		user && (await ctx.db.get("emotional_profiles", user.emotionalProfileId));
	return profile && { clerkUserId: lookup, profile };
}

const userCreditsValidator = v.object({
	activity: v.array(activityEntry),
	balance: v.object({
		allotted: v.number(),
		purchased: v.number(),
		refillsOn: v.string(),
		settling: v.boolean(),
		total: v.number(),
	}),
	/** Present when looked up by Clerk user id. */
	clerkUserId: v.optional(v.string()),
	/** When a second refunded pack flagged them (#969); null if never. */
	flaggedAt: v.union(v.number(), v.null()),
	goodwillGrants: v.array(
		v.object({
			_id: v.id("credit_goodwill_grants"),
			adminClerkUserId: v.string(),
			createdAt: v.number(),
			credits: v.number(),
			reason: v.string(),
		})
	),
	packGrants: v.array(
		v.object({
			credits: v.number(),
			grantedAt: v.number(),
			productId: v.string(),
			/** The store refunded it since (#969). */
			refunded: v.boolean(),
			source: v.union(v.literal("webhook"), v.literal("claim")),
			transactionId: v.string(),
		})
	),
	packRefunds: v.array(
		v.object({
			/** Set when the refund was a gift's (#1030): the claimer's credits it took. */
			giftId: v.optional(v.id("gifts")),
			productId: v.string(),
			refundedAt: v.number(),
			requested: v.number(),
			takenBack: v.number(),
			transactionId: v.string(),
		})
	),
	profileId: v.id("emotional_profiles"),
	tier: v.union(v.literal("free"), v.literal("plus")),
});

/**
 * One user's credits, for support: both balances as the next write will
 * see them (a new month's refill included, not written), the tier, the
 * activity they see in the app plus the talks that cost nothing (a call
 * under the minimum, 0 credits), their pack grants and refunds, goodwill
 * grants, and the repeated-refund flag. Lists are the latest 50, newest
 * first. `lookup` is a Clerk user id or a profile id; null when it names
 * no one. `now` comes from the admin's browser (a query must not read
 * the clock).
 */
export const userCredits = adminQuery({
	args: { lookup: v.string(), now: v.number() },
	handler: async (ctx, args) => {
		const lookup = args.lookup.trim();
		if (lookup.length === 0) {
			return null;
		}
		const found = await profileFor(ctx, ctx.identity.issuer, lookup);
		if (!found) {
			return null;
		}
		const { profile } = found;
		const { allotted, purchased, refillsOn, settling, total } =
			await readCredits(ctx, profile, args.now);
		const profileId = profile._id;
		const refunds = await ctx.db
			.query("credit_pack_refunds")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.order("desc")
			.take(VIEW_LIST_LIMIT);
		const grants = await ctx.db
			.query("credit_pack_grants")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.order("desc")
			.take(VIEW_LIST_LIMIT);
		const goodwill = await ctx.db
			.query("credit_goodwill_grants")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.order("desc")
			.take(VIEW_LIST_LIMIT);
		const { tier } = await getTier(ctx, profile);
		// A refund names its grant's transaction; one past the latest 50 is
		// looked up on its own.
		const refunded = new Set(refunds.map((r) => r.transactionId));
		const packGrants = await Promise.all(
			grants.map(async (g) => ({
				credits: g.credits,
				grantedAt: g.grantedAt,
				productId: g.productId,
				refunded:
					refunded.has(g.transactionId) ||
					(await ctx.db
						.query("credit_pack_refunds")
						.withIndex("by_transactionId", (q) =>
							q.eq("transactionId", g.transactionId)
						)
						.first()) !== null,
				source: g.source,
				transactionId: g.transactionId,
			}))
		);
		return {
			activity: await recentActivity(ctx, profile._id, VIEW_LIST_LIMIT, {
				freeTalks: true,
			}),
			balance: { allotted, purchased, refillsOn, settling, total },
			clerkUserId: found.clerkUserId,
			flaggedAt: profile.creditPackRefundsFlaggedAt ?? null,
			goodwillGrants: goodwill.map((g) => ({
				_id: g._id,
				adminClerkUserId: g.adminClerkUserId,
				createdAt: g.createdAt,
				credits: g.credits,
				reason: g.reason,
			})),
			packGrants,
			packRefunds: refunds.map((r) => ({
				...(r.giftId !== undefined && { giftId: r.giftId }),
				productId: r.productId,
				refundedAt: r.refundedAt,
				requested: r.requested,
				takenBack: r.takenBack,
				transactionId: r.transactionId,
			})),
			profileId: profile._id,
			tier,
		};
	},
	returns: v.union(v.null(), userCreditsValidator),
});

/** At most this many flagged users; staff work the list down. */
const FLAGGED_LIMIT = 100;
/** Refunds counted per flagged user; the flag needs only two. */
const REFUND_COUNT_CAP = 50;

/**
 * Users a second refunded credit pack or gift flagged (#969, #1030), newest
 * flag first, with how many refunds they asked for (counted up to 50). The flag blocks
 * nothing; it's for staff to look at. Read through the flag's own index.
 */
export const flaggedUsers = adminQuery({
	args: {},
	handler: async (ctx) => {
		const profiles = await ctx.db
			.query("emotional_profiles")
			.withIndex("by_creditPackRefundsFlaggedAt", (q) =>
				q.gte("creditPackRefundsFlaggedAt", 0)
			)
			.order("desc")
			.take(FLAGGED_LIMIT);
		return await Promise.all(
			profiles.map(async (p) => ({
				flaggedAt: p.creditPackRefundsFlaggedAt ?? 0,
				profileId: p._id,
				refunds: await refundsAskedBy(ctx, p._id, REFUND_COUNT_CAP),
			}))
		);
	},
	returns: v.array(
		v.object({
			flaggedAt: v.number(),
			profileId: v.id("emotional_profiles"),
			refunds: v.number(),
		})
	),
});

/** Months the usage view shows by default, and at most. */
const USAGE_DEFAULT_MONTHS = 6;
const USAGE_MAX_MONTHS = 24;
const SECONDS_PER_MINUTE = 60;
const CENTS_PER_DOLLAR = 100;

/** Talk minutes and talks priced at about what they cost, to the cent. */
const estimatedCostUsd = (minutes: number, talks: number) =>
	Math.round(
		(minutes * TALK_COST_PER_MINUTE_USD + talks * TALK_COST_PER_TALK_USD) *
			CENTS_PER_DOLLAR
	) / CENTS_PER_DOLLAR;

/**
 * Talk usage for the last `months` UTC months (6 by default, at most 24),
 * `now`'s month first: for each month, a free row then a Plus row, with
 * talks settled, how many were under the free minimum, talk minutes
 * charged, and the estimated cost ($0.10 a talk minute plus $0.05 a talk,
 * free talks included). `unreportedTalks` are connected talks whose end
 * was never reported: in neither the talks, the minutes nor the cost. The
 * tier is the person's when the talk settled.
 * Talks from before #971 shipped aren't counted. `now` comes from the
 * admin's browser.
 */
export const talkUsage = adminQuery({
	args: { months: v.optional(v.number()), now: v.number() },
	handler: async (ctx, args) => {
		const asked = Number.isFinite(args.months)
			? Math.floor(args.months ?? 0)
			: USAGE_DEFAULT_MONTHS;
		const count = Math.max(1, Math.min(USAGE_MAX_MONTHS, asked));
		const usage = await usageFor(ctx, monthsBack(args.now, count));
		return usage.map((u) => {
			const minutes = u.seconds / SECONDS_PER_MINUTE;
			return {
				...u,
				estimatedCostUsd: estimatedCostUsd(minutes, u.talks),
				minutes,
			};
		});
	},
	returns: v.array(
		v.object({
			estimatedCostUsd: v.number(),
			minutes: v.number(),
			month: v.string(),
			seconds: v.number(),
			talks: v.number(),
			tier: v.union(v.literal("free"), v.literal("plus")),
			unchargedTalks: v.number(),
			unreportedTalks: v.number(),
		})
	),
});
