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
export const RETRY_DELAYS_MS = [
	30 * SECOND_MS,
	2 * MINUTE_MS,
	10 * MINUTE_MS,
	HOUR_MS,
] as const;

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

const QUEUE_LOOK = 10;
const QUEUE_SHOWN = 100;
const TRYING_LOOK = 10;
export const OVERDUE_MS = 15 * MINUTE_MS;
export const ENDING_MS = 10 * MINUTE_MS;

type Run = Extract<NonNullable<Doc<"gifts">["plusGrant"]>, { endsAt: number }>;

export const runOf = (gift: Doc<"gifts">): Run | undefined => {
	const grant = gift.plusGrant;
	return grant?.state === "waiting" ||
		grant?.state === "refunded" ||
		grant?.state === "forfeited"
		? undefined
		: grant;
};

export const refundedBeforeItRan = (gift: Doc<"gifts">) => {
	const grant = gift.plusGrant;
	if (grant?.state === "refunded") {
		return grant.endsAt === undefined || grant.wasGranted === false;
	}
	return grant?.state === "revoking" && grant.wasGranted === false;
};

export const isTrying = (gift: Doc<"gifts">) => runOf(gift)?.state === "trying";

export const isStarting = (gift: Doc<"gifts">) =>
	gift.status === "unclaimed" && isTrying(gift);

export const isWaiting = (gift: Doc<"gifts">) =>
	gift.status === "claimed" && gift.plusGrant?.state === "waiting";

const claimOrder = (gift: Doc<"gifts">) => gift.claimedAt ?? gift._creationTime;

export const isHeldFor = (
	gift: Doc<"gifts">,
	profileId: Id<"emotional_profiles">,
	now: number
) =>
	gift.status === "unclaimed" &&
	gift.claimerProfileId === profileId &&
	(runOf(gift)?.endsAt ?? 0) > now;

export const needsStart = (gift: Doc<"gifts">, now: number) => {
	const run = runOf(gift);
	return !(isStarting(gift) && run) || now > run.nextTryAt + OVERDUE_MS;
};

type GrantState = NonNullable<Doc<"gifts">["plusGrant"]>["state"];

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

const isOverdue = (gift: Doc<"gifts">, now: number) => {
	const run = runOf(gift);
	return run?.state === "trying" && now > run.nextTryAt + OVERDUE_MS;
};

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
	await tellGiver(ctx, gift);
	if (!(await hasPlusOrGiftedMonth(ctx, profile, now))) {
		await startOldestWaiting(ctx, profile._id, now);
	}
}

export async function startWaitingAfterPlus(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	const trying = await monthsIn(ctx, profile._id, "trying").take(TRYING_LOOK);
	const plusNow = await hasPremium(ctx, profile);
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
 * A refunded month's revoke gone quiet: its try is long overdue, and the
 * month hasn't ended. Convex doesn't retry actions, so it would hold the
 * queue, and keep Plus, to the month's end.
 */
const isDeadRevoke = (gift: Doc<"gifts">, now: number) => {
	const run = runOf(gift);
	return (
		run?.state === "revoking" &&
		now > run.nextTryAt + OVERDUE_MS &&
		run.endsAt > now
	);
};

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

const SWEEP_PAGE = 100;

export const sweepWaiting = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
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
 * The caller's gifted Plus months waiting to start, in the order they will:
 * when each was claimed.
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
 * from now, or from their first claim when it's already held for them, so
 * an earlier grant RevenueCat applied matches.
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

export const target = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = gift && isTrying(gift) ? runOf(gift) : undefined;
		if (!(run && gift?.claimerProfileId)) {
			return null;
		}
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
