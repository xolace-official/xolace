/**
 * Store refunds of gifts (#1030, #1031, ADR 0009). The refund reaches the
 * pack webhook on the giver's transaction, and `credits/refunds.ts` logs it
 * once per transaction and flags the giver; this is what it does to the
 * gift.
 *
 * A Plus month's (#1031): a month granted or being granted, not yet ended,
 * is revoked through RevenueCat, so Plus ends early; a waiting one leaves
 * the queue, the others keeping their order. RevenueCat revokes every
 * promotional grant of Plus at once (never a subscription, but a grant
 * staff made from its dashboard too), so a revoke is safe only while no
 * other month runs: until it's done the refunded month counts as running
 * (`plusMonth.ts`), and the next waiting month starts after it, as the
 * queue starts any month. Nothing is revoked for a month already over, a
 * run that stopped (every try failed), or a month in its last minutes once
 * the next has started (`ENDING_MS`): the revoke would end that one too.
 * A stopped run, or a waiting month that kept its end, may have been
 * granted after all with the answer lost; that grant runs to its end, and
 * is logged.
 *
 * A try that had begun when the refund came may still land: the revoke
 * waits until any try in flight must have answered (`OVERDUE_MS`), so it
 * comes after. Tries not begun see the refund and grant nothing. A revoke
 * that fails is retried with the grant's backoff, then logged; the month
 * then runs to its own end and holds the queue until it does. A revoke not
 * done by `ENDING_MS` before that end is given up: the month runs out and
 * the queue moves on, as for any month ending, so a late retry never ends
 * the month that starts next.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { takeBackPack } from "../credits/credits";
import { revokePromotionalEntitlement } from "../credits/storePurchases";
import { PLUS_ENTITLEMENT_ID } from "../lib/premium";
import {
	ENDING_MS,
	giftedMonthRuns,
	OVERDUE_MS,
	RETRY_DELAYS_MS,
	runOf,
	startWaitingAfterPlus,
} from "./plusMonth";

/**
 * Applies a gift's refund to the gift. Unclaimed (or cancelled by staff),
 * it turns "refunded" if it was claimable, so its code stops working.
 * Claimed, it stays claimed (the giver learns only that). A credit gift's
 * credits are then taken back from its claimer as a refunded pack's are
 * from its buyer: purchased credits only, never below zero, what a talk in
 * progress holds once it gives it back. A claimer whose account was deleted
 * forfeited them already. A Plus month is taken back as above. Either way
 * the gift notes when it was refunded, for the giver's repeated-refund flag.
 */
export async function takeBackGift(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	now: number
) {
	await ctx.db.patch("gifts", gift._id, {
		refundedAt: now,
		...(gift.status === "unclaimed" && { status: "refunded" as const }),
	});
	if (gift.kind === "plus_month") {
		await takeBackPlusMonth(ctx, gift, now);
	}
	const requested = gift.status === "claimed" ? (gift.credits ?? 0) : 0;
	const claimer =
		requested > 0 && gift.claimerProfileId
			? await ctx.db.get("emotional_profiles", gift.claimerProfileId)
			: null;
	const { owed, takenBack } = claimer
		? await takeBackPack(ctx, {
				credits: requested,
				productId: gift.productId,
				profileId: claimer._id,
				transactionId: gift.transactionId,
			})
		: { owed: 0, takenBack: 0 };
	return {
		askedBy: gift.giverProfileId,
		// Only whose credits it took: a row naming them shows in their
		// credit activity, so a Plus month's names no one.
		from: claimer?._id,
		giftId: gift._id,
		owed,
		productId: gift.productId,
		requested,
		takenBack,
	};
}

/** A grant that may have been applied with its answer lost, left to run. */
const logUnrevoked = (gift: Doc<"gifts">, endsAt: number | undefined) => {
	if (endsAt !== undefined && endsAt > Date.now()) {
		console.warn(
			"[gifts] refunded Plus month not revoked: a grant applied with its answer lost runs to its end",
			{ endsAt, giftId: gift._id, transactionId: gift.transactionId }
		);
	}
};

/**
 * A refunded Plus month (#1031): out of the queue if it waits; its grant
 * revoked if it's granted or being granted and hasn't ended, once any try
 * in flight must have answered, unless the next month has started.
 */
async function takeBackPlusMonth(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	now: number
) {
	const grant = gift.plusGrant;
	if (grant?.state === "waiting") {
		logUnrevoked(gift, grant.endsAt);
		await ctx.db.patch("gifts", gift._id, {
			plusGrant: { state: "refunded" },
		});
		return;
	}
	const run = runOf(gift);
	if (run?.state === "stopped") {
		logUnrevoked(gift, run.endsAt);
	}
	const runsNow =
		run !== undefined &&
		run.endsAt > now &&
		(run.state === "trying" || run.state === "granted");
	if (!(run && runsNow)) {
		return;
	}
	if (
		gift.claimerProfileId &&
		(await giftedMonthRuns(ctx, gift.claimerProfileId, now, gift._id))
	) {
		// Its last minutes, the next month started: revoking would end both.
		await ctx.db.patch("gifts", gift._id, {
			plusGrant: {
				endsAt: run.endsAt,
				state: "refunded",
				wasGranted: run.state === "granted",
			},
		});
		return;
	}
	// A try due by now may have begun before the refund, and land after it.
	const inFlight = run.state === "trying" && run.nextTryAt <= now;
	const revokeAt = inFlight ? Math.max(now, run.nextTryAt + OVERDUE_MS) : now;
	await ctx.db.patch("gifts", gift._id, {
		plusGrant: {
			attempts: 0,
			endsAt: run.endsAt,
			nextTryAt: revokeAt,
			state: "revoking",
			wasGranted: run.state === "granted",
		},
	});
	await ctx.scheduler.runAfter(revokeAt - now, internal.gifts.refunds.revoke, {
		giftId: gift._id,
	});
}

/** Whose grant a refunded month's revoke ends, while it's being revoked. */
export const revokeTarget = internalQuery({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		if (gift?.plusGrant?.state !== "revoking") {
			return null;
		}
		return {
			endsAt: gift.plusGrant.endsAt,
			// A claimer whose account is gone took their RevenueCat customer with it.
			...(gift.claimerProfileId && { profileId: gift.claimerProfileId }),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			endsAt: v.number(),
			profileId: v.optional(v.id("emotional_profiles")),
		})
	),
});

/** One try at revoking a refunded Plus month's grant. */
export const revoke = internalAction({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const due = await ctx.runQuery(internal.gifts.refunds.revokeTarget, {
			giftId,
		});
		if (!due) {
			return null;
		}
		if (due.endsAt - ENDING_MS <= Date.now()) {
			// Too late: once it ends the queue moves on, and a revoke landing
			// then would end the next month too.
			await ctx.runMutation(internal.gifts.refunds.revokeGivenUp, { giftId });
			return null;
		}
		if (due.profileId) {
			try {
				await revokePromotionalEntitlement(due.profileId, PLUS_ENTITLEMENT_ID);
			} catch (error) {
				console.error("[gifts] Plus month revoke failed", error);
				await ctx.runMutation(internal.gifts.refunds.revokeFailed, { giftId });
				return null;
			}
		}
		await ctx.runMutation(internal.gifts.refunds.revoked, { giftId });
		return null;
	},
	returns: v.null(),
});

/**
 * RevenueCat revoked it: the month is refunded and runs no longer, so the
 * next waiting month may start, as when any Plus ends.
 */
export const revoked = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		if (gift?.plusGrant?.state === "revoking") {
			await refundedNowRunsNoLonger(ctx, gift, gift.plusGrant);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Its revoke wasn't done in time (`ENDING_MS` before the month's end): the
 * grant runs out on its own, a few minutes on, and it's logged. The month
 * is refunded, and the queue moves on as when a granted month is ending.
 */
export const revokeGivenUp = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		if (gift?.plusGrant?.state === "revoking") {
			console.warn(
				"[gifts] refunded Plus month not revoked before its last minutes; it runs to its end",
				{
					endsAt: gift.plusGrant.endsAt,
					giftId,
					transactionId: gift.transactionId,
				}
			);
			await refundedNowRunsNoLonger(ctx, gift, gift.plusGrant);
		}
		return null;
	},
	returns: v.null(),
});

/** A refunded month that runs no longer: the next waiting month may start. */
async function refundedNowRunsNoLonger(
	ctx: MutationCtx,
	gift: Doc<"gifts">,
	{ endsAt, wasGranted }: { endsAt: number; wasGranted?: boolean }
) {
	await ctx.db.patch("gifts", gift._id, {
		plusGrant: {
			endsAt,
			state: "refunded",
			...(wasGranted !== undefined && { wasGranted }),
		},
	});
	const profile = gift.claimerProfileId
		? await ctx.db.get("emotional_profiles", gift.claimerProfileId)
		: null;
	if (profile) {
		await startWaitingAfterPlus(ctx, profile, Date.now());
	}
}

/**
 * A revoke failed: retry after the next wait. After the last, it's logged
 * and stays "revoking": its grant may run to its end, and holds the queue
 * until then.
 */
export const revokeFailed = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const grant = gift?.plusGrant;
		if (!(gift && grant?.state === "revoking")) {
			return null;
		}
		const attempts = grant.attempts + 1;
		const wait = RETRY_DELAYS_MS[attempts - 1];
		if (wait === undefined) {
			console.error(
				"[gifts] RevenueCat never revoked a refunded Plus month; it runs to its end",
				{ endsAt: grant.endsAt, giftId, transactionId: gift.transactionId }
			);
			await ctx.db.patch("gifts", giftId, {
				plusGrant: { ...grant, attempts },
			});
			return null;
		}
		await ctx.db.patch("gifts", giftId, {
			plusGrant: { ...grant, attempts, nextTryAt: Date.now() + wait },
		});
		await ctx.scheduler.runAfter(wait, internal.gifts.refunds.revoke, {
			giftId,
		});
		return null;
	},
	returns: v.null(),
});
