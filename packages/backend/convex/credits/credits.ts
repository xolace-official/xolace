import { Credits } from "@clipin/convex-credits";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { dayStartMs, localDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";
import { FREE_ALLOTMENT, PLUS_ALLOTMENT } from "./config";
import { recordTalkUsage } from "./usage";

export const REASON = {
	gift: "gift",
	goodwill: "goodwill",
	monthly: "monthly allotment",
	pack: "credit pack",
	packRefunded: "credit pack refunded",
	piece: "piece",
	plusEnded: "Plus ended",
	plusStarted: "Plus started",
	shortPiece: "piece came back short",
	talk: "talk",
	unusedTalk: "unused talk time",
	weekly: "weekly talk time",
} as const;

export const GOODWILL_KEY_PREFIX = "goodwill:";

const ledger = new Credits(components.credits);
const purchasedLedger = new Credits(components.credits, "purchased");

const MAX_OPEN_HOLDS = 20;
const MAX_OWING_REFUNDS = 20;
const EARLIEST_TIMEZONE = "Pacific/Kiritimati";

type TalkHold = Doc<"talk_charges">;
export type FixedHold = Doc<"credit_holds">;
export type Hold = TalkHold | FixedHold;

const isFixed = (row: Hold): row is FixedHold => "kind" in row;

const REASON_OF_KIND = {
	piece: REASON.piece,
} as const satisfies Record<FixedHold["kind"], string>;

const GIVE_BACK_OF_KIND = {
	piece: REASON.shortPiece,
} as const satisfies Record<FixedHold["kind"], string>;

const giveBackReasonOf = (row: Hold) =>
	isFixed(row) ? GIVE_BACK_OF_KIND[row.kind] : REASON.unusedTalk;
type ProfileId = Id<"emotional_profiles">;
type Profile = Doc<"emotional_profiles">;

const MONTH_KEY_LENGTH = 7;

function nextMonth(month: string): string {
	const [year, oneBased] = month.split("-").map(Number);
	// Date.UTC's month is 0-based, so the 1-based month is already the next one.
	const next = new Date(Date.UTC(year, oneBased, 1));
	return next.toISOString().slice(0, MONTH_KEY_LENGTH);
}

async function periodAt(ctx: QueryCtx, profile: Profile, now: number) {
	const timezone = await profileTimezone(ctx, profile);
	const local = localDayKey(now, timezone).slice(0, MONTH_KEY_LENGTH);
	const marked = profile.creditsMonthOf;
	const ahead = marked !== undefined && marked > local;
	const month = ahead ? marked : local;
	const refillsOn = `${nextMonth(month)}-01`;
	return {
		month,
		periodStart: dayStartMs(
			`${month}-01`,
			ahead ? EARLIEST_TIMEZONE : timezone
		),
		refilled: marked !== undefined && marked >= local,
		refillsAt: dayStartMs(refillsOn, timezone),
		refillsOn,
	};
}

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

const allottedPart = (row: Hold) => row.reserved - (row.purchasedReserved ?? 0);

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

const gapTo = (allotment: number, balance: number, held: number) =>
	Math.max(-balance, allotment - (balance + held));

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

const keyOf = (row: Hold, step: string) => {
	if (isFixed(row)) {
		return `${row.kind}:${row.subject}:${step}`;
	}
	return row.talkKey
		? `talk:${row.sessionId}:${row.talkKey}:${step}`
		: `talk:${row.sessionId}:${step}`;
};

const referenceOf = (row: Hold) => (isFixed(row) ? row.subject : row.sessionId);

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

const chargedOf = (row: Hold, used: number) =>
	Math.min(row.reserved, Math.max(0, used));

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

export async function completeHold(
	ctx: MutationCtx,
	row: FixedHold,
	now: number,
	used = row.reserved
) {
	const { periodStart } = await refill(ctx, row.emotionalProfileId, now);
	await finish(ctx, row, used, periodStart);
}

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

interface PackTransaction {
	credits: number;
	productId: string;
	profileId: ProfileId;
	transactionId: string;
}

export async function grantPack(ctx: MutationCtx, pack: PackTransaction) {
	await purchasedLedger.grant(ctx, {
		amount: pack.credits,
		key: `pack:${pack.transactionId}`,
		owner: pack.profileId,
		reason: REASON.pack,
		reference: pack.productId,
	});
}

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

const purchasedHeld = (holds: Hold[], at: number) =>
	holds
		.filter((row) => row.startedAt <= at)
		.reduce((sum, row) => sum + (row.purchasedReserved ?? 0), 0);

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

export interface LedgerHistory {
	movements: LedgerMovement[];
	since: number | null;
}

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
