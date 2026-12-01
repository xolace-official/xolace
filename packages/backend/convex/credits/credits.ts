/**
 * Credits (#973; designed in #965, ADR 0006): the one way into the `convex-credits` ledger.
 * 1 credit = 1 talk second; the owner is the emotional profile. Nothing else
 * imports the component, so the buckets, the period and the hold lifecycle
 * can change here without touching callers.
 *
 * Today there is one bucket, the component's default account, which becomes
 * **allotted credits**. It refills lazily to the allotment (15 min, Plus
 * only) on the first read or write of a new period, the person's local week
 * from Monday. Every write refills first.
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
import { dayStartMs, localDayKey, shiftDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";

const ledger = new Credits(components.credits);

/** What a week's refill tops the balance up to. #966 makes it monthly. */
const WEEKLY_ALLOTMENT = 15 * 60;
const DAYS_PER_WEEK = 7;
// ponytail: a person has one or two open talks at most; 20 is generous.
const MAX_OPEN_HOLDS = 20;

/** A hold: credits set aside for one feature use, until settled or released. */
export type Hold = Doc<"talk_charges">;
type ProfileId = Id<"emotional_profiles">;

/** The local Monday ("YYYY-MM-DD") of the week `now` falls in. */
function weekOf(now: number, timezone: string): string {
	const day = new Date(`${localDayKey(now, timezone)}T00:00:00Z`);
	// getUTCDay() is 0 on Sunday; Monday is the week's first day.
	day.setUTCDate(
		day.getUTCDate() - ((day.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK)
	);
	return day.toISOString().slice(0, 10);
}

function openHolds(ctx: QueryCtx, profileId: ProfileId) {
	return ctx.db
		.query("talk_charges")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(MAX_OPEN_HOLDS);
}

/** The ledger balance and what a refill at `now` would add to it. */
async function creditsAt(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const balance = await ledger.balance(ctx, { owner: profile._id });
	const timezone = await profileTimezone(ctx, profile);
	const period = weekOf(now, timezone);
	const periodStart = dayStartMs(period, timezone);
	const refillsAt = dayStartMs(shiftDayKey(period, DAYS_PER_WEEK), timezone);
	if (profile.talkWeekOf && profile.talkWeekOf >= period) {
		return { balance, period, periodStart, refill: 0, refillsAt };
	}
	// This period's holds are already out of the balance, so they count
	// toward the allotment. Earlier ones don't: their leftover is forfeited.
	const held = (await openHolds(ctx, profile._id))
		.filter((r) => r.startedAt >= periodStart)
		.reduce((s, r) => s + r.reserved, 0);
	return {
		balance,
		period,
		periodStart,
		refill: Math.max(0, WEEKLY_ALLOTMENT - (balance + held)),
		refillsAt,
	};
}

/**
 * A user's credits as the next write will see them, refill included.
 * Read-only. `period` names the current period (today its local Monday);
 * `settling` is true while a hold's use has ended but it isn't settled yet.
 */
export async function readCredits(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const { balance, period, refill, refillsAt } = await creditsAt(
		ctx,
		profile,
		now
	);
	// Not the session: every turn patches it, and this would re-run with it.
	const settling = (await openHolds(ctx, profile._id)).some(
		(r) => r.endedAt !== undefined
	);
	return { balance: balance + refill, period, refillsAt, settling };
}

/**
 * Refills allotted credits if a new period has begun, once per period.
 * Returns the balance after it and the start of the current period.
 */
export async function refill(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile) {
		return { balance: 0, periodStart: now };
	}
	const at = await creditsAt(ctx, profile, now);
	if (at.refill > 0) {
		await ledger.grant(ctx, {
			amount: at.refill,
			key: `talk:${profileId}:week:${at.period}`,
			owner: profileId,
			reason: "weekly talk time",
			reference: at.period,
		});
	}
	// A timezone moved west can read an earlier period: never step back.
	if (!profile.talkWeekOf || profile.talkWeekOf < at.period) {
		await ctx.db.patch("emotional_profiles", profileId, {
			talkWeekOf: at.period,
		});
	}
	return {
		balance: at.balance + at.refill,
		periodStart: at.periodStart,
	};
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

/** Gives a hold back, or charges it in full if it's from an earlier period. */
async function releaseOrForfeit(
	ctx: MutationCtx,
	row: Hold,
	periodStart: number
) {
	if (row.startedAt < periodStart) {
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
	let periodStart = now;
	if (profile) {
		const timezone = await profileTimezone(ctx, profile);
		periodStart = dayStartMs(weekOf(now, timezone), timezone);
	}
	await releaseOrForfeit(ctx, row, periodStart);
}
