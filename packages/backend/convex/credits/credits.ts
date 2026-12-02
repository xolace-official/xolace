/**
 * Credits (#973; designed in #965, ADR 0006): the one way into the `convex-credits` ledger.
 * 1 credit = 1 talk second; the owner is the emotional profile. Nothing else
 * imports the component, so the buckets, the period and the hold lifecycle
 * can change here without touching callers. Prices and allotments: ./config.
 *
 * Two buckets per owner. **Allotted credits** are the component's default
 * account, as they were before purchased credits existed. They refill lazily to the allotment for the user's current tier
 * (free or Plus) on the first read or write of a new period, the user's
 * local calendar month (#966): what was left doesn't carry over, so a
 * leftover above the allotment is forfeited too. Every write refills
 * first. Plus starting tops them up to the Plus allotment at once; Plus
 * ending clamps them to the free one, and so does a hold giving credits
 * back to a free user. **Purchased credits** (#968) are their own namespace
 * (`purchased`), granted once per store transaction by a credit pack and
 * never expiring: no refill, forfeit or clamp ever touches them. What a
 * caller sees as the balance is the total of both.
 *
 * A **hold** sets credits aside for one feature use (today a talk opening)
 * and is recorded as a `talk_charges` row. It takes allotted credits first,
 * then purchased, and may span both: one component charge per bucket on
 * the one row. It is later settled to what was used (allotted first), the
 * rest given back, or released whole. A hold's allotted part from an
 * earlier period doesn't count toward the new allotment, and what it didn't
 * use is forfeited (as any leftover is at the refill), never given back into
 * the new period. Its purchased part never expires: it is charged only what
 * the talk used past the allotted part, and the rest given back.
 *
 * The ledger outlives account deletion and data wipe (no text, ids and
 * amounts only; the component has no delete). Documented under "Survives
 * deletion" in docs/foundation/xolace-technical.md.
 */
import { Credits } from "@clipin/convex-credits";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { dayStartMs, localDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";
import { FREE_ALLOTMENT, PLUS_ALLOTMENT } from "./config";

/** Allotted credits: the default namespace, so balances and keys from before #968 hold. */
const ledger = new Credits(components.credits);
/** Purchased credits (#968). Idempotency keys are per namespace. */
const purchasedLedger = new Credits(components.credits, "purchased");

// ponytail: a person has one or two open talks at most; 20 is generous.
const MAX_OPEN_HOLDS = 20;
/** UTC+14: where a month starts first, so no refill of it can be earlier. */
const EARLIEST_TIMEZONE = "Pacific/Kiritimati";

/** A hold: credits set aside for one feature use, until settled or released. */
export type Hold = Doc<"talk_charges">;
type ProfileId = Id<"emotional_profiles">;
type Profile = Doc<"emotional_profiles">;

/** "YYYY-MM" is the first 7 characters of a "YYYY-MM-DD" date. */
const MONTH_KEY_LENGTH = 7;

/** The month ("YYYY-MM") after `month`. */
function nextMonth(month: string): string {
	const [year, oneBased] = month.split("-").map(Number);
	// Date.UTC's month is 0-based, so the 1-based month is already the next one.
	const next = new Date(Date.UTC(year, oneBased, 1));
	return next.toISOString().slice(0, MONTH_KEY_LENGTH);
}

/**
 * The current period: the local month `now` falls in, or the marker's if
 * that is later (a timezone moved west never steps back into a month
 * already refilled). Its name, when it started, and the next refill.
 */
async function periodAt(ctx: QueryCtx, profile: Profile, now: number) {
	const timezone = await profileTimezone(ctx, profile);
	const local = localDayKey(now, timezone).slice(0, MONTH_KEY_LENGTH);
	const marked = profile.creditsMonthOf;
	const ahead = marked !== undefined && marked > local;
	const month = ahead ? marked : local;
	const refillsOn = `${nextMonth(month)}-01`;
	return {
		month,
		// Ahead, the marker's month hasn't begun here yet but was refilled
		// elsewhere: its start is the earliest anywhere, not one still to come.
		periodStart: dayStartMs(
			`${month}-01`,
			ahead ? EARLIEST_TIMEZONE : timezone
		),
		/** True once this period's allotment has been refilled. */
		refilled: marked !== undefined && marked >= local,
		refillsAt: dayStartMs(refillsOn, timezone),
		refillsOn,
	};
}

function openHolds(ctx: QueryCtx, profileId: ProfileId) {
	return ctx.db
		.query("talk_charges")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(MAX_OPEN_HOLDS);
}

/** What a hold set aside from allotted credits; the rest of it is purchased. */
const allottedPart = (row: Hold) => row.reserved - (row.purchasedReserved ?? 0);

/**
 * What this period's open holds have set aside from allotted credits: it
 * counts toward the allotment. Their purchased parts never do.
 */
async function heldSince(
	ctx: QueryCtx,
	profileId: ProfileId,
	periodStart: number
) {
	return (await openHolds(ctx, profileId))
		.filter((r) => r.startedAt >= periodStart)
		.reduce((s, r) => s + allottedPart(r), 0);
}

const allotmentFor = async (ctx: QueryCtx, profile: Profile) =>
	(await hasPremium(ctx, profile)) ? PLUS_ALLOTMENT : FREE_ALLOTMENT;

/**
 * How far `balance` is from `allotment`, counting this period's open holds:
 * positive to top up, negative to forfeit (never more than the balance).
 */
const gapTo = (allotment: number, balance: number, held: number) =>
	Math.max(-balance, allotment - (balance + held));

/** The allotted balance and what a refill at `now` would change it by. */
async function creditsAt(ctx: QueryCtx, profile: Profile, now: number) {
	const balance = await ledger.balance(ctx, { owner: profile._id });
	const period = await periodAt(ctx, profile, now);
	if (period.refilled) {
		return { ...period, balance, change: 0 };
	}
	const held = await heldSince(ctx, profile._id, period.periodStart);
	const allotment = await allotmentFor(ctx, profile);
	return { ...period, balance, change: gapTo(allotment, balance, held) };
}

/** Takes `amount` credits away: the component has no debit, so a reserve completed at once. */
async function forfeit(
	ctx: MutationCtx,
	use: {
		profileId: ProfileId;
		amount: number;
		key: string;
		reason: string;
		reference: string;
	}
) {
	const { chargeId } = await ledger.reserve(ctx, {
		amount: use.amount,
		key: `${use.key}:reserve`,
		owner: use.profileId,
		reason: use.reason,
		reference: use.reference,
	});
	await ledger.complete(ctx, { chargeId, key: `${use.key}:complete` });
}

/**
 * Drops a free user's allotted credits to the free allotment if above it,
 * this period's open holds counted (they're left alone). Re-checks Plus, so
 * nothing changes while Plus is still active.
 */
async function clampToFree(
	ctx: MutationCtx,
	profile: Profile,
	periodStart: number,
	key: string,
	reason: string
) {
	if (await hasPremium(ctx, profile)) {
		return;
	}
	const balance = await ledger.balance(ctx, { owner: profile._id });
	const held = await heldSince(ctx, profile._id, periodStart);
	const gap = gapTo(FREE_ALLOTMENT, balance, held);
	if (gap < 0) {
		await forfeit(ctx, {
			amount: -gap,
			key,
			profileId: profile._id,
			reason,
			reference: key,
		});
	}
}

/**
 * A user's credits as the next write will see them, refill included.
 * Read-only. `allotted` and `purchased` are the two buckets, `total` their
 * sum, the balance to show and gate on. `period` names the current period (its local first day,
 * "YYYY-MM-01"); `refillsAt` / `refillsOn` are the next refill's instant and
 * local date; `settling` is true while a hold's use has ended but it isn't
 * settled yet.
 */
export async function readCredits(
	ctx: QueryCtx,
	profile: Profile,
	now: number
) {
	const { balance, change, month, refillsAt, refillsOn } = await creditsAt(
		ctx,
		profile,
		now
	);
	const purchased = await purchasedLedger.balance(ctx, { owner: profile._id });
	// Not the session: every turn patches it, and this would re-run with it.
	const settling = (await openHolds(ctx, profile._id)).some(
		(r) => r.endedAt !== undefined
	);
	return {
		allotted: balance + change,
		period: `${month}-01`,
		purchased,
		refillsAt,
		refillsOn,
		settling,
		total: balance + change + purchased,
	};
}

/**
 * Refills allotted credits to the allotment if a new period has begun, once
 * per period: tops up, or forfeits a leftover above it. Returns the
 * allotted balance after it, the total with purchased credits, and the
 * current period.
 */
export async function refill(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile) {
		return { allotted: 0, month: "", periodStart: now, total: 0 };
	}
	const at = await creditsAt(ctx, profile, now);
	const key = `credits:${profileId}:month:${at.month}`;
	if (at.change > 0) {
		await ledger.grant(ctx, {
			amount: at.change,
			key,
			owner: profileId,
			reason: "monthly allotment",
			reference: at.month,
		});
	} else if (at.change < 0) {
		await forfeit(ctx, {
			amount: -at.change,
			key: `${key}:over-allotment`,
			profileId,
			reason: "monthly allotment",
			reference: at.month,
		});
	}
	if (!at.refilled) {
		await ctx.db.patch("emotional_profiles", profileId, {
			creditsMonthOf: at.month,
		});
	}
	const allotted = at.balance + at.change;
	const purchased = await purchasedLedger.balance(ctx, { owner: profileId });
	return {
		allotted,
		month: at.month,
		periodStart: at.periodStart,
		total: allotted + purchased,
	};
}

/**
 * Plus started or ended (#966). Started: allotted credits top up to the
 * Plus allotment now. Ended (a lapse or a refund): they drop to the free
 * allotment if above it. Both refill first and re-check Plus, so a hook
 * that doesn't match the entitlement changes nothing; this period's open
 * holds count toward the allotment and are left alone. Each change has its
 * own key, so a second change in the same month still lands.
 */
export async function applyPlusChange(
	ctx: MutationCtx,
	profileId: ProfileId,
	change: "started" | "ended",
	now: number
) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile) {
		return;
	}
	const {
		allotted: balance,
		month,
		periodStart,
	} = await refill(ctx, profileId, now);
	const key = `credits:${profileId}:month:${month}:plus-${change}:${now}`;
	if (change === "ended") {
		await clampToFree(ctx, profile, periodStart, key, "Plus ended");
		return;
	}
	if (!(await hasPremium(ctx, profile))) {
		return;
	}
	const held = await heldSince(ctx, profileId, periodStart);
	const topUp = gapTo(PLUS_ALLOTMENT, balance, held);
	if (topUp > 0) {
		await ledger.grant(ctx, {
			amount: topUp,
			key,
			owner: profileId,
			reason: "Plus started",
			reference: month,
		});
	}
}

/**
 * Sets `amount` credits aside for one talk opening: allotted credits first,
 * then purchased. The caller refills and sizes it first (`amount` must not
 * exceed the total); the opening's session and key name the hold, so a
 * retry can't hold twice. Each bucket's charge has the same key in its own
 * namespace.
 */
export async function hold(
	ctx: MutationCtx,
	use: {
		profileId: ProfileId;
		amount: number;
		sessionId: Id<"sessions">;
		talkKey: string;
		now: number;
	}
) {
	const allotted = await ledger.balance(ctx, { owner: use.profileId });
	const fromAllotted = Math.min(use.amount, allotted);
	const fromPurchased = use.amount - fromAllotted;
	const reserve = {
		key: `talk:${use.sessionId}:${use.talkKey}:reserve`,
		owner: use.profileId,
		reason: "talk",
		reference: use.sessionId,
	};
	const allottedCharge =
		fromAllotted > 0
			? await ledger.reserve(ctx, { ...reserve, amount: fromAllotted })
			: null;
	const purchasedCharge =
		fromPurchased > 0
			? await purchasedLedger.reserve(ctx, {
					...reserve,
					amount: fromPurchased,
				})
			: null;
	await ctx.db.insert("talk_charges", {
		chargeId: allottedCharge?.chargeId,
		emotionalProfileId: use.profileId,
		...(purchasedCharge && {
			purchasedChargeId: purchasedCharge.chargeId,
			purchasedReserved: fromPurchased,
		}),
		reserved: use.amount,
		sessionId: use.sessionId,
		startedAt: use.now,
		talkKey: use.talkKey,
	});
}

/** A row from before #604 keeps the session's keys; an opening's own are apart. */
const keyOf = (row: Hold, step: string) =>
	row.talkKey
		? `talk:${row.sessionId}:${row.talkKey}:${step}`
		: `talk:${row.sessionId}:${step}`;

/**
 * A hold gave credits back: if Plus ended while it was open, they mustn't
 * lift a free user past the free allotment.
 */
async function clampAfterGiveBack(
	ctx: MutationCtx,
	row: Hold,
	periodStart: number
) {
	const profile = await ctx.db.get(
		"emotional_profiles",
		row.emotionalProfileId
	);
	if (profile) {
		await clampToFree(
			ctx,
			profile,
			periodStart,
			keyOf(row, "clamp"),
			"Plus ended"
		);
	}
}

/**
 * Charges one bucket's part of a hold `charged` of its `reserved` credits
 * and gives the rest back: released whole when nothing was charged.
 */
async function settlePart(
	ctx: MutationCtx,
	bucket: Credits,
	part: { chargeId: string; reserved: number; charged: number },
	key: (step: string) => string
) {
	if (part.charged === 0) {
		await bucket.release(ctx, {
			chargeId: part.chargeId,
			key: key("release"),
		});
		return;
	}
	await bucket.complete(ctx, {
		chargeId: part.chargeId,
		key: key("complete"),
	});
	if (part.reserved > part.charged) {
		await bucket.refund(ctx, {
			amount: part.reserved - part.charged,
			chargeId: part.chargeId,
			key: key("refund"),
			reason: "unused talk time",
		});
	}
}

/**
 * Settles a hold to `used` credits (capped at the hold), allotted first,
 * and deletes it. A hold from an earlier period forfeits its whole allotted
 * part; its purchased part is charged only what the talk used past that,
 * the rest given back. Each bucket's calls have their own keys, so a retry
 * after a partial run replays instead of charging twice.
 */
async function finish(
	ctx: MutationCtx,
	row: Hold,
	used: number,
	periodStart: number
) {
	const charged = Math.min(row.reserved, Math.max(0, used));
	const earlier = row.startedAt < periodStart;
	const allotted = allottedPart(row);
	const allottedCharged = earlier ? allotted : Math.min(allotted, charged);
	const key = (step: string) => keyOf(row, step);
	if (row.chargeId !== undefined) {
		await settlePart(
			ctx,
			ledger,
			{ charged: allottedCharged, chargeId: row.chargeId, reserved: allotted },
			key
		);
	}
	if (row.purchasedChargeId !== undefined) {
		await settlePart(
			ctx,
			purchasedLedger,
			{
				charged: Math.max(0, charged - allotted),
				chargeId: row.purchasedChargeId,
				reserved: row.purchasedReserved ?? 0,
			},
			key
		);
	}
	await ctx.db.delete("talk_charges", row._id);
	if (allottedCharged < allotted) {
		await clampAfterGiveBack(ctx, row, periodStart);
	}
}

/**
 * Charges a hold `used` credits (capped at the hold), allotted first, and
 * gives the rest back. The hold is gone after, so a redelivery finds nothing.
 */
export async function settleHold(
	ctx: MutationCtx,
	row: Hold,
	used: number,
	now: number
) {
	const { periodStart } = await refill(ctx, row.emotionalProfileId, now);
	await finish(ctx, row, used, periodStart);
}

/**
 * Gives a whole hold back, except an allotted part from an earlier period:
 * that leftover was forfeited at the refill, so it is charged in full.
 * Doesn't refill: a caller that should (the sweep) calls `refill` first.
 */
export async function releaseHold(ctx: MutationCtx, row: Hold, now: number) {
	const profile = await ctx.db.get(
		"emotional_profiles",
		row.emotionalProfileId
	);
	const periodStart = profile
		? (await periodAt(ctx, profile, now)).periodStart
		: now;
	await finish(ctx, row, 0, periodStart);
}

/** One store transaction of a credit pack, and the credits it brings. */
type PackTransaction = {
	profileId: ProfileId;
	credits: number;
	productId: string;
	transactionId: string;
};

/**
 * Grants a verified credit pack's credits to purchased credits (#968), once
 * per store transaction: the key is the transaction, and the same
 * transaction always brings the same product and credits. The caller
 * verifies it with the store first and records the grant.
 */
export async function grantPack(ctx: MutationCtx, pack: PackTransaction) {
	await purchasedLedger.grant(ctx, {
		amount: pack.credits,
		key: `pack:${pack.transactionId}`,
		owner: pack.profileId,
		reason: "credit pack",
		reference: pack.productId,
	});
}

/**
 * Takes a refunded pack's credits back from purchased credits (#969), never
 * allotted ones and never below zero: up to what is available now, so
 * credits a talk in progress holds aren't taken (what it gives back when it
 * settles stays with the user). Keyed by the transaction, so a second call
 * for it takes nothing more. Returns the credits taken back.
 */
export async function takeBackPack(ctx: MutationCtx, pack: PackTransaction) {
	const available = await purchasedLedger.balance(ctx, {
		owner: pack.profileId,
	});
	const amount = Math.min(pack.credits, Math.max(0, available));
	if (amount === 0) {
		return 0;
	}
	const key = `pack:${pack.transactionId}:refund`;
	const { chargeId } = await purchasedLedger.reserve(ctx, {
		amount,
		key: `${key}:reserve`,
		owner: pack.profileId,
		reason: "credit pack refunded",
		reference: pack.productId,
	});
	await purchasedLedger.complete(ctx, { chargeId, key: `${key}:complete` });
	return amount;
}
