/**
 * Claiming a month of Plus as a free user (#1028, ADR 0009): a RevenueCat
 * promotional grant of the Plus entitlement on the claimer's customer, so
 * the app (which reads Plus from RevenueCat) and the server's Plus check
 * (the mirrored entitlement, once RevenueCat's webhook lands) both see it.
 * The entitlement-activated hook then tops allotted credits up to the Plus
 * allotment, as for any Plus.
 *
 * The claim holds the gift for its claimer and schedules the grant; the
 * gift reads as claimed only once RevenueCat has granted it. A failed
 * grant is retried with backoff, always with the same end, so RevenueCat
 * ignores a repeat of a grant it applied but whose answer was lost. After
 * the last try the gift stays held, still unclaimed, and the claimer's next
 * claim starts a new run for the same month, so RevenueCat ignores it if an
 * earlier try was applied after all. A try that never answered (its action
 * died) is started again once it's long overdue: by the next claim, or by
 * the hourly sweep, which stops the run instead when the month has ended or
 * another gifted month runs.
 *
 * Someone who already has Plus, a gifted month running, or months already
 * waiting saves the month instead (#1029): it's theirs at once ("claimed",
 * so the giver sees it arrived) and waits in claim order. Once nothing runs
 * (no Plus, no month being granted or unended), the oldest waiting month
 * starts as a run of tries like the above, its end a month from then. Only
 * one month runs at a time. Two things start it: the entitlement-
 * deactivated hook, at once, when Plus ends early (a refund, a
 * cancellation with time left); and an hourly sweep, since RevenueCat's
 * webhook for Plus simply running out lands after it has, when the
 * component no longer counts it active and fires no hook. A waiting
 * month's run that fails every try waits again, first in line, for the
 * next sweep, keeping its end: RevenueCat may have applied a try whose
 * answer was lost, and the same end makes it ignore the repeat. A queued
 * try that never answered (its action died) is started again by the sweep,
 * with the same end, or waits again keeping it while they have Plus. A
 * month whose kept end has passed (they had Plus meanwhile) may have run or
 * not: RevenueCat is asked whether it gave a grant ending then. If it did,
 * the month ran; if not, it starts with a fresh end, never discarded.
 *
 * A refunded month (#1031, `refunds.ts`) granted or being granted is
 * revoked; until RevenueCat has revoked it, it counts as running, so no
 * month starts that the revoke would end too.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	type MutationCtx,
	type QueryCtx,
	query,
} from "../_generated/server";
import {
	grantPromotionalEntitlement,
	wasPromotionalEntitlementGranted,
} from "../credits/storePurchases";
import { requireAuth } from "../lib/auth";
import { hasPremium, PLUS_ENTITLEMENT_ID } from "../lib/premium";
import { captureGiftEvent } from "./analytics";
import { tellGiver } from "./push";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
/**
 * Waits before each retry of a failed grant. With the first try, five in
 * all over about an hour and a quarter; then the run stops.
 */
export const RETRY_DELAYS_MS = [
	30 * SECOND_MS,
	2 * MINUTE_MS,
	10 * MINUTE_MS,
	HOUR_MS,
] as const;

/** One calendar month after `ms`, in UTC; the 31st falls back to the month's last day. */
export function oneMonthAfter(ms: number): number {
	const d = new Date(ms);
	const year = d.getUTCFullYear();
	const month = d.getUTCMonth() + 1;
	const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	return Date.UTC(
		year,
		month,
		Math.min(d.getUTCDate(), lastDay),
		d.getUTCHours(),
		d.getUTCMinutes(),
		d.getUTCSeconds(),
		d.getUTCMilliseconds()
	);
}

/**
 * Waiting months one look reads, oldest first: the next to start, and a few
 * behind it in case it ended while every try failed.
 */
const QUEUE_LOOK = 10;
/** Waiting months the app lists; far more than anyone holds. */
const QUEUE_SHOWN = 100;
/** Months being granted one claimer's look reads: one at a time, normally. */
const TRYING_LOOK = 10;
/** Longer than any action runs: a try this overdue never answered. */
export const OVERDUE_MS = 15 * MINUTE_MS;
/**
 * A gifted month ending this soon counts as over when Plus ends: its own
 * expiry reaches us about when it ends, give or take the clocks.
 */
export const ENDING_MS = 10 * MINUTE_MS;

type Run = Extract<NonNullable<Doc<"gifts">["plusGrant"]>, { endsAt: number }>;

/**
 * A Plus month's run of grant tries (or its revoke), once it has one: not
 * while it waits, nor once it's refunded or forfeited (#1033).
 */
export const runOf = (gift: Doc<"gifts">): Run | undefined => {
	const grant = gift.plusGrant;
	return grant?.state === "waiting" ||
		grant?.state === "refunded" ||
		grant?.state === "forfeited"
		? undefined
		: grant;
};

/**
 * A refunded Plus month that never ran (#1031): it was refunded while it
 * waited, or before RevenueCat confirmed its grant. Its claimer sees it
 * cancelled; one that ran stays theirs, as history.
 */
export const refundedBeforeItRan = (gift: Doc<"gifts">) => {
	const grant = gift.plusGrant;
	if (grant?.state === "refunded") {
		return grant.endsAt === undefined || grant.wasGranted === false;
	}
	return grant?.state === "revoking" && grant.wasGranted === false;
};

/** A Plus month being granted: held for its claimer, or started from the queue. */
export const isTrying = (gift: Doc<"gifts">) => runOf(gift)?.state === "trying";

/** A Plus month held for its claimer while RevenueCat grants it. */
export const isStarting = (gift: Doc<"gifts">) =>
	gift.status === "unclaimed" && isTrying(gift);

/** A claimed Plus month waiting for its claimer's Plus to end (#1029). */
export const isWaiting = (gift: Doc<"gifts">) =>
	gift.status === "claimed" && gift.plusGrant?.state === "waiting";

/** When a waiting month was claimed: its place in the queue. */
const claimOrder = (gift: Doc<"gifts">) => gift.claimedAt ?? gift._creationTime;

/**
 * A month `profileId` claimed that hasn't started and hasn't ended: being
 * granted, or stopped. Theirs to claim again, whatever RevenueCat says.
 */
export const isHeldFor = (
	gift: Doc<"gifts">,
	profileId: Id<"emotional_profiles">,
	now: number
) =>
	gift.status === "unclaimed" &&
	gift.claimerProfileId === profileId &&
	(runOf(gift)?.endsAt ?? 0) > now;

/**
 * Whether a claim (re)starts the grant: nobody's granting it, its run
 * stopped, or its try is long overdue. A retry while it's going starts nothing.
 */
export const needsStart = (gift: Doc<"gifts">, now: number) => {
	const run = runOf(gift);
	return !(isStarting(gift) && run) || now > run.nextTryAt + OVERDUE_MS;
};

type GrantState = NonNullable<Doc<"gifts">["plusGrant"]>["state"];

/**
 * `profileId`'s Plus months in one state, by end; with `endsAfter`, only
 * those ending later. Never their credit gifts or other months.
 */
const monthsIn = (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	state: GrantState,
	endsAfter?: number
) =>
	ctx.db.query("gifts").withIndex("by_claimer_and_plusGrant", (q) => {
		const inState = q
			.eq("claimerProfileId", profileId)
			.eq("plusGrant.state", state);
		return endsAfter === undefined
			? inState
			: inState.gt("plusGrant.endsAt", endsAfter);
	});

/**
 * The first `limit` months waiting for `profileId`, oldest claim first: the
 * order they start in. The index keeps claim order (`claimedAt`, set on
 * every waiting month, then creation), so only those are read.
 */
async function waitingFor(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit: number
) {
	return (
		await ctx.db
			.query("gifts")
			.withIndex("by_claimer_and_plusGrant_claimedAt", (q) =>
				q.eq("claimerProfileId", profileId).eq("plusGrant.state", "waiting")
			)
			.take(limit)
	)
		.filter(isWaiting)
		.sort(
			(a, b) =>
				claimOrder(a) - claimOrder(b) || a._creationTime - b._creationTime
		);
}

/**
 * Whether `profileId` has a gifted month granted or being granted that
 * hasn't ended, or one being revoked (`isRevoking`, a held revoke past its
 * month's end included), other than `except`: a new month would run
 * alongside it, or be ended by its revoke.
 */
export async function giftedMonthRuns(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number,
	except?: Id<"gifts">
): Promise<boolean> {
	for (const state of ["trying", "granted"] as const) {
		const months = await monthsIn(ctx, profileId, state, now).take(2);
		if (months.some((gift) => gift._id !== except)) {
			return true;
		}
	}
	return await isRevoking(ctx, profileId, now, except);
}

/**
 * Whether `profileId` has Plus now, or a gifted month granted or being
 * granted that hasn't ended: a new month would run alongside it.
 */
export async function hasPlusOrGiftedMonth(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<boolean> {
	return (
		(await hasPremium(ctx, profile)) ||
		(await giftedMonthRuns(ctx, profile._id, now))
	);
}

/**
 * Whether a Plus month `profile` claims now must wait (#1029): they have
 * Plus or a gifted month running, or months already wait, which go first.
 */
export async function mustWait(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<boolean> {
	return (
		(await hasPlusOrGiftedMonth(ctx, profile, now)) ||
		(await waitingFor(ctx, profile._id, 1)).length > 0
	);
}

/** A month being granted whose try never answered: its action died. */
const isOverdue = (gift: Doc<"gifts">, now: number) => {
	const run = runOf(gift);
	return run?.state === "trying" && now > run.nextTryAt + OVERDUE_MS;
};

/** A month started from the queue whose try never answered. */
const isStuck = (gift: Doc<"gifts">, now: number) =>
	gift.status === "claimed" && isOverdue(gift, now);

/**
 * A month held for its claimer whose try never answered: tried again with
 * the same end, as their next claim would. Stopped instead when that end
 * has passed or another gifted month runs, so it no longer counts as
 * running and their next claim decides. Says whether it's being granted.
 */
async function retryHeldMonth(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	run: Run,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	if (
		run.endsAt > now &&
		!(await giftedMonthRuns(ctx, profileId, now, gift._id))
	) {
		await startPlusMonth(ctx, gift, profileId, now);
		return true;
	}
	await ctx.db.patch("gifts", gift._id, {
		plusGrant: { ...run, state: "stopped" },
	});
	return false;
}

/**
 * Starts a claimed month's run of tries, ending at `endsAt`. One whose end
 * has passed while every try failed isn't started here: RevenueCat may have
 * applied a try, and a fresh grant would then give a second month, so it
 * waits, first in line, while RevenueCat is asked (`checkEnded`). Says
 * whether the queue is taken care of: started, or being asked about.
 */
async function runClaimedMonth(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	endsAt: number,
	now: number
): Promise<boolean> {
	if (endsAt <= now) {
		if (!gift.claimerProfileId) {
			return false;
		}
		await ctx.db.patch("gifts", gift._id, {
			plusGrant: { endsAt, state: "waiting" },
		});
		await ctx.scheduler.runAfter(0, internal.gifts.plusMonth.checkEnded, {
			endsAt,
			giftId: gift._id,
			profileId: gift.claimerProfileId,
		});
		return true;
	}
	await ctx.db.patch("gifts", gift._id, {
		plusGrant: { attempts: 0, endsAt, nextTryAt: now, state: "trying" },
	});
	await ctx.scheduler.runAfter(0, internal.gifts.plusMonth.grant, {
		giftId: gift._id,
	});
	return true;
}

/**
 * Starts `profileId`'s oldest waiting month, if any: its end a month from
 * now (or the end it kept from a run that failed), granted by the same
 * tries as a free user's claim. The caller has made sure no other month runs.
 */
async function startOldestWaiting(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	now: number
) {
	for (const next of await waitingFor(ctx, profileId, QUEUE_LOOK)) {
		const kept =
			next.plusGrant?.state === "waiting" ? next.plusGrant.endsAt : undefined;
		const endsAt = kept ?? oneMonthAfter(now);
		if (await runClaimedMonth(ctx, next, endsAt, now)) {
			return;
		}
	}
}

/**
 * Saves a Plus month for `profile`, who has Plus or months before it
 * (#1029): theirs now, waiting its turn. If nothing actually runs (their
 * Plus ended while months waited, and no hook started them), the oldest
 * starts now.
 */
export async function waitPlusMonth(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	await ctx.db.patch("gifts", gift._id, {
		claimedAt: now,
		claimerProfileId: profile._id,
		plusGrant: { state: "waiting" },
		status: "claimed",
	});
	await captureGiftEvent(ctx, profile._id, {
		event: "gift_claimed",
		properties: { kind: gift.kind },
	});
	// Claimed now, so the giver hears now; `granted` stays quiet when it starts.
	await tellGiver(ctx, gift);
	if (!(await hasPlusOrGiftedMonth(ctx, profile, now))) {
		await startOldestWaiting(ctx, profile._id, now);
	}
}

/**
 * Starts `profile`'s oldest waiting month if nothing runs (#1029): called
 * when Plus ends (the entitlement-deactivated hook) and by the hourly
 * sweep. Nothing starts while they have Plus, a month is being granted, or
 * a granted month hasn't ended (RevenueCat's webhook for it not landed
 * yet). Transactions run one at a time, so redelivered or concurrent
 * webhooks and sweeps start one month: the second sees the first's tries.
 */
export async function startWaitingAfterPlus(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const trying = await monthsIn(ctx, profile._id, "trying").take(TRYING_LOOK);
	const plusNow = await hasPremium(ctx, profile);
	// A queued try that never answered (its action died): tried again with
	// the same end. With Plus showing, that Plus may be its own grant
	// (applied before the action died) or a subscription since: no telling
	// which, so it waits again, first in line, keeping its end. Once Plus
	// ends it starts again: RevenueCat ignores a repeat of an applied grant,
	// and an end already passed means it ran. Never alongside a subscription.
	let stopped = 0;
	for (const gift of trying) {
		const run = runOf(gift);
		if (!(run && isOverdue(gift, now))) {
			continue;
		}
		if (gift.status !== "claimed") {
			if (!(await retryHeldMonth(ctx, gift, run, profile._id, now))) {
				stopped += 1;
			}
			continue;
		}
		if (plusNow) {
			await ctx.db.patch("gifts", gift._id, {
				plusGrant: { endsAt: run.endsAt, state: "waiting" },
			});
		} else if (await runClaimedMonth(ctx, gift, run.endsAt, now)) {
			return;
		}
	}
	await retryDeadRevokes(ctx, profile._id, now);
	if (plusNow) {
		return;
	}
	const running =
		trying.length > stopped ||
		(await monthsIn(ctx, profile._id, "granted", now + ENDING_MS).first()) !==
			null ||
		(await isRevoking(ctx, profile._id, now));
	if (!running) {
		await startOldestWaiting(ctx, profile._id, now);
	}
}

/**
 * A refunded month whose grant isn't revoked yet, or whose revoke is held
 * (`refunds.revoked`): a revoke landing would end the next month too. A
 * hold can outlast the month, so it counts past the month's end. It began
 * by that end (no try starts in the last `ENDING_MS`, and an action stops
 * within it) and lasts `OVERDUE_MS`, so older months aren't read.
 */
async function isRevoking(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number,
	except?: Id<"gifts">
) {
	const revoking = await monthsIn(
		ctx,
		profileId,
		"revoking",
		now - OVERDUE_MS
	).take(TRYING_LOOK);
	return revoking.some((gift) => {
		const run = runOf(gift);
		return (
			gift._id !== except &&
			run?.state === "revoking" &&
			(run.endsAt > now || run.nextTryAt > now)
		);
	});
}

/**
 * A refunded month's revoke gone quiet (#1031): its try is long overdue
 * (never started, or began and must have answered), and the month hasn't
 * ended. Convex doesn't retry actions, so it would hold the queue, and keep
 * Plus, to the month's end. One given up after its last failure waits for
 * that end (`refunds.revokeFailed`), so it's never overdue.
 */
const isDeadRevoke = (gift: Doc<"gifts">, now: number) => {
	const run = runOf(gift);
	return (
		run?.state === "revoking" &&
		now > run.nextTryAt + OVERDUE_MS &&
		run.endsAt > now
	);
};

/**
 * Tries a revoke gone quiet again, as the next try: a try scheduled before
 * that starts late is then stale and stops (`refunds.beginRevoke`), so no
 * two tries run at once. The revoke still gives itself up near the month's
 * end.
 */
async function retryDeadRevokes(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	now: number
) {
	const revoking = await monthsIn(ctx, profileId, "revoking", now).take(
		TRYING_LOOK
	);
	for (const gift of revoking) {
		const run = runOf(gift);
		if (run?.state === "revoking" && isDeadRevoke(gift, now)) {
			const attempt = run.attempts + 1;
			await ctx.db.patch("gifts", gift._id, {
				plusGrant: { ...run, attempts: attempt, nextTryAt: now },
			});
			await ctx.scheduler.runAfter(0, internal.gifts.refunds.revoke, {
				attempt,
				giftId: gift._id,
			});
		}
	}
}

/** Waiting months the sweep looks at per transaction. */
const SWEEP_PAGE = 100;

/**
 * Every claimer with a month waiting, a try that never answered, or
 * a refunded month's revoke gone quiet gets one look
 * (`startWaitingAfterPlus`): the hourly cron's backstop for Plus that ran
 * out with no hook (#1029), and for a grant or revoke whose action died.
 * Pages through the waiting months, then the months being granted, then
 * those being revoked, a transaction per page.
 */
export const sweepWaiting = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
		// Which months this page reads; absent is "waiting", which goes first.
		state: v.optional(v.union(v.literal("trying"), v.literal("revoking"))),
	},
	handler: async (ctx, { cursor, state }) => {
		const page = await ctx.db
			.query("gifts")
			.withIndex("by_plusGrantState", (q) =>
				q.eq("plusGrant.state", state ?? "waiting")
			)
			.paginate({ cursor: cursor ?? null, numItems: SWEEP_PAGE });
		const now = Date.now();
		const needsLook = (gift: Doc<"gifts">) => {
			if (state === "trying") {
				return isOverdue(gift, now);
			}
			return state === "revoking" ? isDeadRevoke(gift, now) : isWaiting(gift);
		};
		const claimers = new Set(
			page.page.flatMap((gift) =>
				needsLook(gift) && gift.claimerProfileId ? [gift.claimerProfileId] : []
			)
		);
		for (const profileId of claimers) {
			const profile = await ctx.db.get("emotional_profiles", profileId);
			if (profile) {
				await startWaitingAfterPlus(ctx, profile, now);
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.gifts.plusMonth.sweepWaiting, {
				cursor: page.continueCursor,
				...(state && { state }),
			});
		} else if (state !== "revoking") {
			await ctx.scheduler.runAfter(0, internal.gifts.plusMonth.sweepWaiting, {
				state: state === undefined ? "trying" : "revoking",
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * The caller's gifted Plus months waiting to start, in the order they will
 * (#1029): when each was claimed. The app shows "Xolace+ month waiting".
 */
export const waiting = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		return (await waitingFor(ctx, profile._id, QUEUE_SHOWN)).map((gift) => ({
			claimedAt: claimOrder(gift),
		}));
	},
	returns: v.array(v.object({ claimedAt: v.number() })),
});

/**
 * Holds a Plus-month gift for `profileId` and schedules its grant: a month
 * from now, or from their first claim when it's already held for them (a
 * stopped or overdue run), so an earlier grant RevenueCat applied matches.
 */
export async function startPlusMonth(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	profileId: Id<"emotional_profiles">,
	now: number
) {
	const held = isHeldFor(gift, profileId, now) ? runOf(gift) : undefined;
	const endsAt = held ? held.endsAt : oneMonthAfter(now);
	await ctx.db.patch("gifts", gift._id, {
		claimerProfileId: profileId,
		plusGrant: { attempts: 0, endsAt, nextTryAt: now, state: "trying" },
	});
	await ctx.scheduler.runAfter(0, internal.gifts.plusMonth.grant, {
		giftId: gift._id,
	});
}

/** Who a grant is for and when it ends, while its gift is being granted; starts its try. */
export const target = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = gift && isTrying(gift) ? runOf(gift) : undefined;
		if (!(run && gift?.claimerProfileId)) {
			return null;
		}
		// The try begins now, however late the scheduler ran it: a refund
		// waits for it from here (`OVERDUE_MS`), not from when it was due.
		await ctx.db.patch("gifts", giftId, {
			plusGrant: { ...run, nextTryAt: Date.now() },
		});
		return { endsAt: run.endsAt, profileId: gift.claimerProfileId };
	},
	returns: v.union(
		v.null(),
		v.object({ endsAt: v.number(), profileId: v.id("emotional_profiles") })
	),
});

/** One try at RevenueCat's promotional grant for a gift being granted. */
export const grant = internalAction({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const due = await ctx.runMutation(internal.gifts.plusMonth.target, {
			giftId,
		});
		if (!due) {
			return null;
		}
		try {
			await grantPromotionalEntitlement(
				due.profileId,
				PLUS_ENTITLEMENT_ID,
				due.endsAt
			);
		} catch (error) {
			console.error("[gifts] Plus month grant failed", error);
			await ctx.runMutation(internal.gifts.plusMonth.failed, { giftId });
			return null;
		}
		await ctx.runMutation(internal.gifts.plusMonth.granted, { giftId });
		return null;
	},
	returns: v.null(),
});

/**
 * RevenueCat granted it: the gift is claimed. Once, however often it's
 * called. A waiting month was claimed already: it's only running now.
 */
export const granted = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = gift && isTrying(gift) ? runOf(gift) : undefined;
		if (!(gift && run && gift.claimerProfileId)) {
			return null;
		}
		if (gift.status === "claimed") {
			await ctx.db.patch("gifts", giftId, {
				plusGrant: { ...run, state: "granted" },
			});
			return null;
		}
		await ctx.db.patch("gifts", giftId, {
			claimedAt: Date.now(),
			plusGrant: { ...run, state: "granted" },
			status: "claimed",
		});
		await captureGiftEvent(ctx, gift.claimerProfileId, {
			event: "gift_claimed",
			properties: { kind: gift.kind },
		});
		await tellGiver(ctx, gift);
		return null;
	},
	returns: v.null(),
});

/**
 * A try failed: retry after the next wait, or stop the run after the last.
 * A month started from the queue (already claimed) goes back to waiting
 * instead, first in line, so it isn't lost, with its end kept.
 */
export const failed = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = gift && isTrying(gift) ? runOf(gift) : undefined;
		if (!(gift && run)) {
			return null;
		}
		const now = Date.now();
		const attempts = run.attempts + 1;
		const wait = RETRY_DELAYS_MS[attempts - 1];
		if (wait === undefined && gift.status === "claimed") {
			await ctx.db.patch("gifts", giftId, {
				plusGrant: { endsAt: run.endsAt, state: "waiting" },
			});
			return null;
		}
		await ctx.db.patch("gifts", giftId, {
			plusGrant: {
				...run,
				attempts,
				nextTryAt: now + (wait ?? 0),
				state: wait === undefined ? "stopped" : "trying",
			},
		});
		if (wait !== undefined) {
			await ctx.scheduler.runAfter(wait, internal.gifts.plusMonth.grant, {
				giftId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Asks RevenueCat whether a waiting month whose kept end has passed was
 * granted after all (a try applied, its answer lost). No answer leaves it
 * waiting: the next sweep asks again.
 */
export const checkEnded = internalAction({
	args: {
		endsAt: v.number(),
		giftId: v.id("gifts"),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { endsAt, giftId, profileId }) => {
		let ran: boolean;
		try {
			ran = await wasPromotionalEntitlementGranted(
				profileId,
				PLUS_ENTITLEMENT_ID,
				endsAt
			);
		} catch (error) {
			console.error("[gifts] Plus month check failed", error);
			return null;
		}
		await ctx.runMutation(internal.gifts.plusMonth.endedChecked, {
			endsAt,
			giftId,
			ran,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * RevenueCat's answer for a waiting month whose kept end has passed. It
 * ran: granted, as history. It never ran: it drops that end and starts
 * afresh, first in line, once nothing else runs. Then the queue moves on.
 * Once, however often it's called: a month no longer waiting with that end
 * is left alone.
 */
export const endedChecked = internalMutation({
	args: { endsAt: v.number(), giftId: v.id("gifts"), ran: v.boolean() },
	handler: async (ctx, { endsAt, giftId, ran }) => {
		const gift = await ctx.db.get("gifts", giftId);
		if (
			!(
				gift?.claimerProfileId &&
				isWaiting(gift) &&
				gift.plusGrant?.endsAt === endsAt
			)
		) {
			return null;
		}
		const now = Date.now();
		if (ran) {
			await ctx.db.patch("gifts", giftId, {
				plusGrant: { attempts: 0, endsAt, nextTryAt: now, state: "granted" },
			});
		} else {
			console.warn(
				"[gifts] Plus month never granted by its kept end: starting afresh",
				{ endsAt, giftId }
			);
			await ctx.db.patch("gifts", giftId, { plusGrant: { state: "waiting" } });
		}
		const profile = await ctx.db.get(
			"emotional_profiles",
			gift.claimerProfileId
		);
		if (profile) {
			await startWaitingAfterPlus(ctx, profile, now);
		}
		return null;
	},
	returns: v.null(),
});
