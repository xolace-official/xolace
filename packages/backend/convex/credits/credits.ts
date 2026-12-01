/**
 * Credits (#973; designed in #965, ADR 0006): the one way into the `convex-credits` ledger.
 * 1 credit = 1 talk second; the owner is the emotional profile. Nothing else
 * imports the component, so the buckets, the period and the hold lifecycle
 * can change here without touching callers. Prices and allotments: ./config.
 *
 * Today there is one bucket, the component's default account: **allotted
 * credits**. They refill lazily to the allotment for the user's current tier
 * (free or Plus) on the first read or write of a new period, the user's
 * local calendar month (#966): what was left doesn't carry over, so a
 * leftover above the allotment is forfeited too. Every write refills
 * first. Plus starting tops them up to the Plus allotment at once; Plus
 * ending clamps them to the free one, and so does a hold giving credits
 * back to a free user.
 *
 * A **hold** sets credits aside for one feature use (today a talk opening)
 * and is recorded as a `talk_charges` row. It is later settled to what was
 * used, the rest given back, or released whole. A hold from an earlier
 * period doesn't count toward the new allotment, and what it didn't use is
 * forfeited (as any leftover is at the refill), never given back into the
 * new period.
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

const ledger = new Credits(components.credits);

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

/** What this period's open holds have set aside: they count toward the allotment. */
async function heldSince(
	ctx: QueryCtx,
	profileId: ProfileId,
	periodStart: number
) {
	return (await openHolds(ctx, profileId))
		.filter((r) => r.startedAt >= periodStart)
		.reduce((s, r) => s + r.reserved, 0);
}

const allotmentFor = async (ctx: QueryCtx, profile: Profile) =>
	(await hasPremium(ctx, profile)) ? PLUS_ALLOTMENT : FREE_ALLOTMENT;

/**
 * How far `balance` is from `allotment`, counting this period's open holds:
 * positive to top up, negative to forfeit (never more than the balance).
 */
const gapTo = (allotment: number, balance: number, held: number) =>
	Math.max(-balance, allotment - (balance + held));

/** The ledger balance and what a refill at `now` would change it by. */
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
 * Read-only. `period` names the current period (its local first day,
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
	// Not the session: every turn patches it, and this would re-run with it.
	const settling = (await openHolds(ctx, profile._id)).some(
		(r) => r.endedAt !== undefined
	);
	return {
		balance: balance + change,
		period: `${month}-01`,
		refillsAt,
		refillsOn,
		settling,
	};
}

/**
 * Refills allotted credits to the allotment if a new period has begun, once
 * per period: tops up, or forfeits a leftover above it. Returns the balance
 * after it and the current period.
 */
export async function refill(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile) {
		return { balance: 0, month: "", periodStart: now };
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
	return {
		balance: at.balance + at.change,
		month: at.month,
		periodStart: at.periodStart,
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
	const { balance, month, periodStart } = await refill(ctx, profileId, now);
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
 * Sets `amount` credits aside for one talk opening. The caller refills and
 * sizes it first (`amount` must not exceed the balance); the opening's
 * session and key name the hold, so a retry can't hold twice.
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
	const { chargeId } = await ledger.reserve(ctx, {
		amount: use.amount,
		key: `talk:${use.sessionId}:${use.talkKey}:reserve`,
		owner: use.profileId,
		reason: "talk",
		reference: use.sessionId,
	});
	await ctx.db.insert("talk_charges", {
		chargeId,
		emotionalProfileId: use.profileId,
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

/** Gives a hold back, or charges it in full if it's from an earlier period. */
async function releaseOrForfeit(
	ctx: MutationCtx,
	row: Hold,
	periodStart: number
) {
	const earlier = row.startedAt < periodStart;
	if (earlier) {
		await ledger.complete(ctx, {
			chargeId: row.chargeId,
			key: keyOf(row, "complete"),
		});
	} else {
		await ledger.release(ctx, {
			chargeId: row.chargeId,
			key: keyOf(row, "release"),
		});
	}
	await ctx.db.delete("talk_charges", row._id);
	if (!earlier) {
		await clampAfterGiveBack(ctx, row, periodStart);
	}
}

/**
 * Charges a hold `used` credits (capped at the hold) and gives the rest
 * back. Nothing used, or a hold from an earlier period, is released as
 * `releaseHold` would. The hold is gone after, so a redelivery finds nothing.
 */
export async function settleHold(
	ctx: MutationCtx,
	row: Hold,
	used: number,
	now: number
) {
	const { periodStart } = await refill(ctx, row.emotionalProfileId, now);
	const charged = Math.min(row.reserved, Math.max(0, used));
	if (charged === 0 || row.startedAt < periodStart) {
		await releaseOrForfeit(ctx, row, periodStart);
		return;
	}
	await ledger.complete(ctx, {
		chargeId: row.chargeId,
		key: keyOf(row, "complete"),
	});
	if (row.reserved > charged) {
		await ledger.refund(ctx, {
			amount: row.reserved - charged,
			chargeId: row.chargeId,
			key: keyOf(row, "refund"),
			reason: "unused talk time",
		});
	}
	await ctx.db.delete("talk_charges", row._id);
	if (row.reserved > charged) {
		await clampAfterGiveBack(ctx, row, periodStart);
	}
}

/**
 * Gives a whole hold back, unless it's from an earlier period: that
 * leftover was forfeited at the refill, so it is charged in full instead.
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
	await releaseOrForfeit(ctx, row, periodStart);
}
