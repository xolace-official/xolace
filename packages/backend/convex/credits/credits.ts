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
 * A **hold** sets credits aside for one feature use. A talk opening's is a
 * `talk_charges` row; a fixed-price spend's (a piece, #996) is a
 * `credit_holds` row, whose `kind` names its ledger keys and reason. Either
 * takes allotted credits first, then purchased, and may span both: one
 * component charge per bucket on the one row. Holds of every kind add up
 * against the one balance, with no priority between them. A talk's is later
 * settled to what was used (allotted first), the rest given back; a
 * fixed-price hold is completed whole. Either can be released whole. A
 * hold's allotted part from an earlier period doesn't count toward the new
 * allotment, and what it didn't use is forfeited (as any leftover is at the
 * refill, and written as one: a monthly movement of its own, so the hold
 * still reads as what it used), never given back into the new period. Its
 * purchased part never expires: it is charged only what was used past the
 * allotted part, and the rest given back.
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
import { recordTalkUsage } from "./usage";

/**
 * Why each ledger movement happened: written here, and read back by the
 * activity (#970, ./activity), which names each one. Never rename a
 * value: the ledger keeps what was written.
 */
export const REASON = {
	/** A credit gift someone else bought, claimed by its code (#1025). */
	gift: "gift",
	goodwill: "goodwill",
	monthly: "monthly allotment",
	pack: "credit pack",
	packRefunded: "credit pack refunded",
	/** A piece's fixed-price hold (#996). */
	piece: "piece",
	plusEnded: "Plus ended",
	plusStarted: "Plus started",
	/** What a piece that came back short gives back of its hold (#997). */
	shortPiece: "piece came back short",
	talk: "talk",
	unusedTalk: "unused talk time",
	/** Weekly talk time's top-up, before the monthly allotment (#966): read only. */
	weekly: "weekly talk time",
} as const;

/**
 * Goodwill grants (#971): purchased credits Xolace staff give, keyed
 * `goodwill:<grantId>` in the `purchased` namespace, so they never collide
 * with a pack's `pack:<txn>` keys and survive like any purchased credit.
 */
export const GOODWILL_KEY_PREFIX = "goodwill:";

/** Allotted credits: the default namespace, so balances and keys from before #968 hold. */
const ledger = new Credits(components.credits);
/** Purchased credits (#968). Idempotency keys are per namespace. */
const purchasedLedger = new Credits(components.credits, "purchased");

// ponytail: a person has one or two open talks, and one piece making, at
// most; 20 of each is generous.
const MAX_OPEN_HOLDS = 20;
// ponytail: refunds still owed from open holds; a second one already flags the profile.
const MAX_OWING_REFUNDS = 20;
/** UTC+14: where a month starts first, so no refill of it can be earlier. */
const EARLIEST_TIMEZONE = "Pacific/Kiritimati";

/** A talk opening's hold, settled to what the talk used. */
type TalkHold = Doc<"talk_charges">;
/** A fixed-price hold (#996), completed or released whole. */
export type FixedHold = Doc<"credit_holds">;
/** A hold: credits set aside for one feature use, until settled or released. */
export type Hold = TalkHold | FixedHold;

const isFixed = (row: Hold): row is FixedHold => "kind" in row;

/** Each fixed-price kind's ledger reason. */
const REASON_OF_KIND = {
	piece: REASON.piece,
} as const satisfies Record<FixedHold["kind"], string>;

/** Why each fixed-price kind gives part of its hold back. */
const GIVE_BACK_OF_KIND = {
	piece: REASON.shortPiece,
} as const satisfies Record<FixedHold["kind"], string>;

/** Why a hold charged part of what it held gives the rest back. */
const giveBackReasonOf = (row: Hold) =>
	isFixed(row) ? GIVE_BACK_OF_KIND[row.kind] : REASON.unusedTalk;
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

/** Every open hold of the profile's, of every kind. */
async function openHolds(ctx: QueryCtx, profileId: ProfileId): Promise<Hold[]> {
	const [talk, fixed] = await Promise.all([
		ctx.db
			.query("talk_charges")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.take(MAX_OPEN_HOLDS),
		ctx.db
			.query("credit_holds")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.take(MAX_OPEN_HOLDS),
	]);
	return [...talk, ...fixed];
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
 * local date; `settling` is true while a talk has ended but its hold isn't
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
		(r) => !isFixed(r) && r.endedAt !== undefined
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
			reason: REASON.monthly,
			reference: at.month,
		});
	} else if (at.change < 0) {
		await forfeit(ctx, {
			amount: -at.change,
			key: `${key}:over-allotment`,
			profileId,
			reason: REASON.monthly,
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
		await clampToFree(ctx, profile, periodStart, key, REASON.plusEnded);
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
			reason: REASON.plusStarted,
			reference: month,
		});
	}
}

/**
 * Reserves `amount` credits, allotted first, then purchased: a charge in
 * each bucket it takes from, both under `key` (each in its own namespace).
 * Returns the hold row's charge fields.
 */
async function reserveBuckets(
	ctx: MutationCtx,
	use: {
		profileId: ProfileId;
		amount: number;
		key: string;
		reason: string;
		reference: string;
	}
) {
	const allotted = await ledger.balance(ctx, { owner: use.profileId });
	const fromAllotted = Math.min(use.amount, allotted);
	const fromPurchased = use.amount - fromAllotted;
	const reserve = {
		key: use.key,
		owner: use.profileId,
		reason: use.reason,
		reference: use.reference,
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
	return {
		chargeId: allottedCharge?.chargeId,
		...(purchasedCharge && {
			purchasedChargeId: purchasedCharge.chargeId,
			purchasedReserved: fromPurchased,
		}),
		reserved: use.amount,
	};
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
	const charges = await reserveBuckets(ctx, {
		amount: use.amount,
		key: `talk:${use.sessionId}:${use.talkKey}:reserve`,
		profileId: use.profileId,
		reason: REASON.talk,
		reference: use.sessionId,
	});
	await ctx.db.insert("talk_charges", {
		...charges,
		emotionalProfileId: use.profileId,
		sessionId: use.sessionId,
		startedAt: use.now,
		talkKey: use.talkKey,
	});
}

/** Whether a bucket's charge is still only reserved: true when there is none. */
async function isPendingCharge(
	ctx: QueryCtx,
	bucket: Credits,
	chargeId: string | undefined
) {
	if (chargeId === undefined) {
		return true;
	}
	const charge = await bucket.getCharge(ctx, { chargeId });
	return charge?.state.kind === "pending";
}

/**
 * Sets a fixed price aside for one use of `kind` (#996), allotted credits
 * first, then purchased, until it is completed (`completeHold`) or released
 * (`releaseHold`) whole. The caller refills and checks the balance first
 * (`amount` must not exceed the total). `subject` names the use (a piece's
 * id): its ledger keys are `<kind>:<subject>:<step>`, its reason the kind's.
 * One hold per subject, ever: while it is open, holding it again returns it
 * and sets nothing more aside; once completed or released, holding it again
 * throws.
 */
export async function holdFixed(
	ctx: MutationCtx,
	use: {
		profileId: ProfileId;
		kind: FixedHold["kind"];
		subject: string;
		amount: number;
		now: number;
	}
): Promise<Id<"credit_holds">> {
	const open = await ctx.db
		.query("credit_holds")
		.withIndex("by_kind_and_subject", (q) =>
			q.eq("kind", use.kind).eq("subject", use.subject)
		)
		.unique();
	if (open) {
		return open._id;
	}
	const charges = await reserveBuckets(ctx, {
		amount: use.amount,
		key: `${use.kind}:${use.subject}:reserve`,
		profileId: use.profileId,
		reason: REASON_OF_KIND[use.kind],
		reference: use.subject,
	});
	// The ledger replays a reserve by its key, so a subject held and settled
	// before gets its old, settled charge back, setting nothing aside.
	const pending = await Promise.all([
		isPendingCharge(ctx, ledger, charges.chargeId),
		isPendingCharge(ctx, purchasedLedger, charges.purchasedChargeId),
	]);
	if (!pending.every(Boolean)) {
		throw new Error(`${use.kind}:${use.subject} was already held and settled`);
	}
	return await ctx.db.insert("credit_holds", {
		...charges,
		emotionalProfileId: use.profileId,
		kind: use.kind,
		startedAt: use.now,
		subject: use.subject,
	});
}

/**
 * A hold's ledger key for `step`. A fixed-price hold's is its kind and
 * subject. A talk row from before #604 keeps the session's keys; an
 * opening's own are apart. The step stays last: the activity groups a
 * talk's movements by the key without it.
 */
const keyOf = (row: Hold, step: string) => {
	if (isFixed(row)) {
		return `${row.kind}:${row.subject}:${step}`;
	}
	return row.talkKey
		? `talk:${row.sessionId}:${row.talkKey}:${step}`
		: `talk:${row.sessionId}:${step}`;
};

/** What a hold's ledger movements refer to: the piece, or the talk's session. */
const referenceOf = (row: Hold) => (isFixed(row) ? row.subject : row.sessionId);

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
			REASON.plusEnded
		);
	}
}

/**
 * Charges one bucket's part of a hold `charged` of its `reserved` credits
 * and gives the rest back, for `giveBack`: released whole when nothing was
 * charged.
 */
async function settlePart(
	ctx: MutationCtx,
	bucket: Credits,
	part: { chargeId: string; reserved: number; charged: number },
	key: (step: string) => string,
	giveBack: string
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
			reason: giveBack,
		});
	}
}

/** What a hold is charged for `used` credits: never below 0 or past the hold. */
const chargedOf = (row: Hold, used: number) =>
	Math.min(row.reserved, Math.max(0, used));

/**
 * Settles a hold to `used` credits (capped at the hold), allotted first,
 * and deletes it. A hold from an earlier period forfeits the allotted
 * credits it didn't use: given back, then taken as the month's leftover, so
 * the hold's own movements sum to what it used. Its purchased part is
 * charged only what was used past the allotted part, the rest given back.
 * Each bucket's calls have their own keys, so a retry after a partial run
 * replays instead of charging twice.
 */
async function finish(
	ctx: MutationCtx,
	row: Hold,
	used: number,
	periodStart: number
) {
	const charged = chargedOf(row, used);
	const earlier = row.startedAt < periodStart;
	const allotted = allottedPart(row);
	const allottedCharged = Math.min(allotted, charged);
	const unused = allotted - allottedCharged;
	const key = (step: string) => keyOf(row, step);
	const giveBack = giveBackReasonOf(row);
	if (row.chargeId !== undefined) {
		await settlePart(
			ctx,
			ledger,
			{ charged: allottedCharged, chargeId: row.chargeId, reserved: allotted },
			key,
			giveBack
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
			key,
			giveBack
		);
	}
	if (isFixed(row)) {
		await ctx.db.delete("credit_holds", row._id);
	} else {
		await ctx.db.delete("talk_charges", row._id);
	}
	if (earlier && unused > 0) {
		await forfeit(ctx, {
			amount: unused,
			key: key("lapsed"),
			profileId: row.emotionalProfileId,
			reason: REASON.monthly,
			reference: referenceOf(row),
		});
	} else if (unused > 0) {
		await clampAfterGiveBack(ctx, row, periodStart);
	}
	if (row.purchasedChargeId !== undefined) {
		const purchasedCharged = Math.max(0, charged - allotted);
		await collectOwedRefunds(
			ctx,
			row,
			(row.purchasedReserved ?? 0) - purchasedCharged
		);
	}
}

/**
 * Charges a hold `used` credits (capped at the hold), allotted first, and
 * gives the rest back. The hold is gone after, so a redelivery finds nothing.
 * Counts the talk in the usage rollup (#971), for admin's usage view, as
 * `talkedS` seconds (`used` by default): what the call ran, past the hold
 * or under the free minimum too, since that is what the provider bills.
 */
export async function settleHold(
	ctx: MutationCtx,
	row: TalkHold,
	{ used, now, talkedS = used }: { used: number; now: number; talkedS?: number }
) {
	const { periodStart } = await refill(ctx, row.emotionalProfileId, now);
	await finish(ctx, row, used, periodStart);
	const profile = await ctx.db.get(
		"emotional_profiles",
		row.emotionalProfileId
	);
	if (profile) {
		await recordTalkUsage(ctx, profile, {
			charged: chargedOf(row, used) > 0,
			now,
			seconds: talkedS,
		});
	}
}

/**
 * Charges a fixed-price hold its whole price (#996), or `used` of it when
 * less was delivered (never more than held), allotted first, and deletes
 * it; the rest goes back. Refills first. Records no talk usage: it isn't
 * talk.
 */
export async function completeHold(
	ctx: MutationCtx,
	row: FixedHold,
	now: number,
	used = row.reserved
) {
	const { periodStart } = await refill(ctx, row.emotionalProfileId, now);
	await finish(ctx, row, used, periodStart);
}

/**
 * Gives a whole hold of any kind back, except an allotted part from an
 * earlier period: that leftover is forfeited, as any is at the refill.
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
interface PackTransaction {
	credits: number;
	productId: string;
	profileId: ProfileId;
	transactionId: string;
}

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
		reason: REASON.pack,
		reference: pack.productId,
	});
}

/** Takes up to `wanted` purchased credits for a refunded pack, never below zero. */
async function takePurchased(
	ctx: MutationCtx,
	pack: Omit<PackTransaction, "credits">,
	wanted: number,
	key: string
) {
	const available = await purchasedLedger.balance(ctx, {
		owner: pack.profileId,
	});
	const amount = Math.min(wanted, Math.max(0, available));
	if (amount === 0) {
		return 0;
	}
	const { chargeId } = await purchasedLedger.reserve(ctx, {
		amount,
		key: `${key}:reserve`,
		owner: pack.profileId,
		reason: REASON.packRefunded,
		reference: pack.productId,
	});
	await purchasedLedger.complete(ctx, { chargeId, key: `${key}:complete` });
	return amount;
}

/** The purchased credits open holds started by `at` have set aside. */
const purchasedHeld = (holds: Hold[], at: number) =>
	holds
		.filter((row) => row.startedAt <= at)
		.reduce((sum, row) => sum + (row.purchasedReserved ?? 0), 0);

/**
 * Takes a refunded pack's credits back from purchased credits (#969), or a
 * refunded credit gift's from its claimer (#1030): never allotted ones and
 * never below zero, up to what is available now. Credits
 * a talk in progress holds can't be taken yet, so the shortfall they could
 * cover is returned as `owed`, for the caller to record: it is taken from
 * what those holds give back when they settle (`collectOwedRefunds`). What
 * the talk uses is spent, as anything spent before the refund is. Keyed by
 * the transaction, so a second call for it takes nothing more.
 */
export async function takeBackPack(ctx: MutationCtx, pack: PackTransaction) {
	const takenBack = await takePurchased(
		ctx,
		pack,
		pack.credits,
		`pack:${pack.transactionId}:refund`
	);
	const held = purchasedHeld(await openHolds(ctx, pack.profileId), Date.now());
	return { owed: Math.min(pack.credits - takenBack, held), takenBack };
}

/**
 * A hold (already deleted) gave `givenBack` purchased credits back: takes
 * from them what refunds recorded while it was open are still owed, oldest
 * first. What is left owed is capped at what the other holds open at the
 * refund still have, so it ends at zero once the last of them settles and
 * never reaches credits bought or held later.
 */
async function collectOwedRefunds(
	ctx: MutationCtx,
	row: Hold,
	givenBack: number
) {
	const owing = await ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_emotionalProfileId_owed", (q) =>
			q.eq("emotionalProfileId", row.emotionalProfileId).gt("owed", 0)
		)
		.take(MAX_OWING_REFUNDS);
	if (owing.length === 0) {
		return;
	}
	const stillOpen = await openHolds(ctx, row.emotionalProfileId);
	let left = givenBack;
	for (const refund of owing.sort((a, b) => a.refundedAt - b.refundedAt)) {
		if (row.startedAt > refund.refundedAt) {
			continue;
		}
		const owed = refund.owed ?? 0;
		const taken = await takePurchased(
			ctx,
			{
				productId: refund.productId,
				profileId: row.emotionalProfileId,
				transactionId: refund.transactionId,
			},
			Math.min(owed, left),
			`pack:${refund.transactionId}:refund:${keyOf(row, "owed")}`
		);
		left -= taken;
		await ctx.db.patch("credit_pack_refunds", refund._id, {
			owed: Math.min(owed - taken, purchasedHeld(stillOpen, refund.refundedAt)),
			takenBack: refund.takenBack + taken,
		});
	}
}

/**
 * Grants a claimed credit gift's credits to the claimer's purchased credits
 * (#1025), the bucket packs fill: they never expire and are spent after
 * allotted credits. Once per gift: the key is the gift, so a retry grants
 * nothing more.
 */
export async function grantGift(
	ctx: MutationCtx,
	gift: {
		profileId: ProfileId;
		credits: number;
		giftId: Id<"gifts">;
		productId: string;
	}
) {
	await purchasedLedger.grant(ctx, {
		amount: gift.credits,
		key: `gift:${gift.giftId}`,
		owner: gift.profileId,
		reason: REASON.gift,
		reference: gift.productId,
	});
}

/**
 * Grants `credits` purchased credits as goodwill from Xolace staff (#971),
 * once per `grantId` (the caller's own record of the grant). They never
 * expire. They share one balance with pack credits, so a refunded pack whose
 * own credits were already spent takes its shortfall from them
 * (`takeBackPack`).
 *
 * @public #971's admin grant calls it; the activity (#970) reads it back.
 */
export async function grantGoodwill(
	ctx: MutationCtx,
	grant: { profileId: ProfileId; credits: number; grantId: string }
) {
	await purchasedLedger.grant(ctx, {
		amount: grant.credits,
		key: `${GOODWILL_KEY_PREFIX}${grant.grantId}`,
		owner: grant.profileId,
		reason: REASON.goodwill,
		reference: grant.grantId,
	});
}

/**
 * One movement of either bucket, as the ledger has it: its `reason` (a
 * `REASON` value), its idempotency `key` and its own `id`. `isReserve`
 * marks credits set aside (a hold), `pending` one whose hold isn't settled
 * yet. `createdAt` sorts them: two movements of one write share `at`,
 * never `createdAt`. What each one means to a user is the activity's to
 * say (./activity).
 */
export interface LedgerMovement {
	at: number;
	createdAt: number;
	credits: number;
	id: string;
	isReserve: boolean;
	key: string;
	pending: boolean;
	reason: string;
}

/**
 * The movements read, and `since`: what they are complete back to. Every
 * movement after `since` was read, in both buckets; at or before it, one
 * bucket was cut short. Null when both were read to their first movement.
 */
export interface LedgerHistory {
	movements: LedgerMovement[];
	since: number | null;
}

/**
 * The latest `take` movements of each bucket, newest first. Read-only; the
 * caller names, groups and trims them, and ignores what is not after
 * `since`.
 */
export async function ledgerHistory(
	ctx: QueryCtx,
	profileId: ProfileId,
	take: number
): Promise<LedgerHistory> {
	const open = new Set<string>();
	for (const row of await openHolds(ctx, profileId)) {
		for (const id of [row.chargeId, row.purchasedChargeId]) {
			if (id !== undefined) {
				open.add(id);
			}
		}
	}
	const pages = await Promise.all(
		[ledger, purchasedLedger].map((bucket) =>
			bucket.history(ctx, {
				owner: profileId,
				paginationOpts: { cursor: null, numItems: take },
			})
		)
	);
	// Pages run newest first, so a cut-short page's last movement is the
	// oldest it reached.
	const cutAt = pages
		.filter(({ isDone, page }) => !isDone && page.length > 0)
		.map(({ page }) => page.at(-1)?.occurredAt ?? 0);
	const movements = pages
		.flatMap(({ page }) => page)
		.map((m) => ({
			at: m.occurredAt,
			createdAt: m._creationTime,
			credits: m.delta,
			id: m._id,
			isReserve: m.kind === "reserve",
			key: m.operationKey,
			pending: m.chargeId !== undefined && open.has(m.chargeId),
			reason: m.reason,
		}))
		.sort((a, b) => b.createdAt - a.createdAt);
	return {
		movements,
		since: cutAt.length > 0 ? Math.max(...cutAt) : null,
	};
}
