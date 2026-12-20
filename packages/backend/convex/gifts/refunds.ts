/**
 * RevenueCat revokes every promotional grant of Plus at once (never a
 * subscription, but a grant staff made from its dashboard too), so a revoke
 * is safe only while no other month runs.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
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
		from: claimer?._id,
		giftId: gift._id,
		owed,
		productId: gift.productId,
		requested,
		takenBack,
	};
}

const logUnrevoked = (gift: Doc<"gifts">, endsAt: number | undefined) => {
	if (endsAt !== undefined && endsAt > Date.now()) {
		console.warn(
			"[gifts] refunded Plus month not revoked: a grant applied with its answer lost runs to its end",
			{ endsAt, giftId: gift._id, transactionId: gift.transactionId }
		);
	}
};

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
		await ctx.db.patch("gifts", gift._id, {
			plusGrant: {
				endsAt: run.endsAt,
				state: "refunded",
				wasGranted: run.state === "granted",
			},
		});
		return;
	}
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
		attempt: 0,
		giftId: gift._id,
	});
}

/** A try that began can't outlive `OVERDUE_MS` (an action stops at 10 minutes). */
const currentTry = (gift: Doc<"gifts"> | null, attempt: number) => {
	const grant = gift?.plusGrant;
	return grant?.state === "revoking" && grant.attempts === attempt
		? grant
		: undefined;
};

export const beginRevoke = internalMutation({
	args: { attempt: v.number(), giftId: v.id("gifts") },
	handler: async (ctx, { attempt, giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = currentTry(gift, attempt);
		if (!(gift && run)) {
			return null;
		}
		await ctx.db.patch("gifts", giftId, {
			plusGrant: { ...run, nextTryAt: Date.now() },
		});
		return {
			endsAt: run.endsAt,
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

export const revoke = internalAction({
	args: { attempt: v.number(), giftId: v.id("gifts") },
	handler: async (ctx, { attempt, giftId }) => {
		const due = await ctx.runMutation(internal.gifts.refunds.beginRevoke, {
			attempt,
			giftId,
		});
		if (!due) {
			return null;
		}
		if (due.endsAt - ENDING_MS <= Date.now()) {
			await ctx.runMutation(internal.gifts.refunds.revokeGivenUp, {
				attempt,
				giftId,
			});
			return null;
		}
		if (due.profileId) {
			try {
				await revokePromotionalEntitlement(due.profileId, PLUS_ENTITLEMENT_ID);
			} catch (error) {
				console.error("[gifts] Plus month revoke failed", error);
				await ctx.runMutation(internal.gifts.refunds.revokeFailed, {
					attempt,
					giftId,
				});
				return null;
			}
		}
		await ctx.runMutation(internal.gifts.refunds.revoked, { attempt, giftId });
		return null;
	},
	returns: v.null(),
});

export const revoked = internalMutation({
	args: { attempt: v.number(), giftId: v.id("gifts") },
	handler: async (ctx, { attempt, giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = currentTry(gift, attempt);
		if (!(gift && run)) {
			return null;
		}
		if (attempt === 0) {
			await refundedNowRunsNoLonger(ctx, gift, run);
			return null;
		}
		const settling = attempt + 1;
		await ctx.db.patch("gifts", giftId, {
			plusGrant: {
				...run,
				attempts: settling,
				nextTryAt: Date.now() + OVERDUE_MS,
			},
		});
		await ctx.scheduler.runAfter(OVERDUE_MS, internal.gifts.refunds.settled, {
			attempt: settling,
			giftId,
		});
		return null;
	},
	returns: v.null(),
});

export const settled = internalMutation({
	args: { attempt: v.number(), giftId: v.id("gifts") },
	handler: async (ctx, { attempt, giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = currentTry(gift, attempt);
		if (gift && run) {
			await refundedNowRunsNoLonger(ctx, gift, run);
		}
		return null;
	},
	returns: v.null(),
});

export const revokeGivenUp = internalMutation({
	args: { attempt: v.number(), giftId: v.id("gifts") },
	handler: async (ctx, { attempt, giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const run = currentTry(gift, attempt);
		if (gift && run) {
			console.warn(
				"[gifts] refunded Plus month not revoked before its last minutes; it runs to its end",
				{
					endsAt: run.endsAt,
					giftId,
					transactionId: gift.transactionId,
				}
			);
			await refundedNowRunsNoLonger(ctx, gift, run);
		}
		return null;
	},
	returns: v.null(),
});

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

export const revokeFailed = internalMutation({
	args: { attempt: v.number(), giftId: v.id("gifts") },
	handler: async (ctx, { attempt, giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		const grant = currentTry(gift, attempt);
		if (!(gift && grant)) {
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
				plusGrant: { ...grant, attempts, nextTryAt: grant.endsAt },
			});
			return null;
		}
		await ctx.db.patch("gifts", giftId, {
			plusGrant: { ...grant, attempts, nextTryAt: Date.now() + wait },
		});
		await ctx.scheduler.runAfter(wait, internal.gifts.refunds.revoke, {
			attempt: attempts,
			giftId,
		});
		return null;
	},
	returns: v.null(),
});
