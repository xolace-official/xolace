import { vOnCompleteArgs } from "@convex-dev/workpool";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	type MutationCtx,
} from "../_generated/server";
import { quoteOpened } from "../dailyQuotes/opened";
import {
	markCheckInSent,
	openEventCheckInCard,
} from "../followUps/eventCheckIn";
import { waitsItsTurn } from "../followUps/turn";
import { reminderHeld } from "../keptQuestions/remind";
import { cameBackSince } from "../memory/checkIns";
import { memoryAccess, reachableItem } from "../memory/gate";
import { ADAPTERS, type ChannelAdapter } from "./adapters";
import { captureDelivery } from "./analytics";
import { ChannelError } from "./channelError";
import {
	accountDeleted,
	channelIneligibility,
	intentAllowed,
	loadNotifications,
	personGates,
	pickChannel,
} from "./router";
import { isCardOpen } from "./telegram/checkIn";
import {
	type ChannelErrorKind,
	channelErrorKindValidator,
	type IneligibilityReason,
	type OutreachChannel,
	type OutreachMoment,
	outreachChannelValidator,
	type SuppressedReason,
} from "./validators";

const MAX_DELIVERIES_PER_OUTREACH = 10;

const MAX_ATTEMPTS = 5;
const DEFAULT_RETRY_MS = 30_000;

export async function startDelivery(
	ctx: MutationCtx,
	args: {
		channel: OutreachChannel;
		isFallback: boolean;
		outreachId: Id<"outreach">;
		runAt?: number;
	}
): Promise<Id<"outreach_deliveries">> {
	const deliveryId = await ctx.db.insert("outreach_deliveries", {
		attempts: 0,
		channel: args.channel,
		createdAt: Date.now(),
		isFallback: args.isFallback,
		outreachId: args.outreachId,
		status: "queued",
	});
	await schedule(ctx, args.channel, deliveryId, { runAt: args.runAt });
	return deliveryId;
}

async function schedule(
	ctx: MutationCtx,
	channel: OutreachChannel,
	deliveryId: Id<"outreach_deliveries">,
	when: { runAt?: number; runAfter?: number }
) {
	const adapter = ADAPTERS[channel];
	if (!adapter) {
		await finish(ctx, deliveryId, "failed", { kind: "permanent" });
		return;
	}
	const options = {
		context: { deliveryId },
		onComplete: internal.outreach.deliver.onDeliveryComplete,
		...(when.runAt === undefined
			? { runAfter: when.runAfter ?? 0 }
			: { runAt: when.runAt }),
	};
	const workId =
		adapter.runtime === "action"
			? await adapter.pool.enqueueAction(
					ctx,
					internal.outreach.deliver.deliverAction,
					{ deliveryId },
					options
				)
			: await adapter.pool.enqueueMutation(
					ctx,
					internal.outreach.deliver.deliver,
					{ deliveryId },
					options
				);
	await ctx.db.patch("outreach_deliveries", deliveryId, { workId });
}

const receiptValidator = v.object({
	notificationLogId: v.optional(v.id("notification_log")),
	providerChatId: v.optional(v.string()),
	providerMessageId: v.optional(v.string()),
});

const attemptErrorValidator = v.object({
	afterMs: v.optional(v.number()),
	code: v.optional(v.string()),
	kind: channelErrorKindValidator,
});

const attemptValidator = v.union(
	v.object({ ok: v.literal(true), receipt: receiptValidator }),
	v.object({ error: attemptErrorValidator, ok: v.literal(false) })
);
type Attempt = Infer<typeof attemptValidator>;

function failedAttempt(error: ChannelError): Attempt {
	return {
		error: {
			kind: error.kind,
			...(error.afterMs !== undefined && { afterMs: error.afterMs }),
			...(error.code !== undefined && { code: error.code }),
		},
		ok: false,
	};
}

async function momentSeen(
	ctx: MutationCtx,
	moment: Exclude<OutreachMoment, { kind: "kept_question" | "memory_item" }>
): Promise<boolean> {
	if (moment.kind === "daily_quote") {
		const quote = await ctx.db.get("daily_quotes", moment.quoteId);
		return !quote || quoteOpened(quote);
	}
	if (moment.kind === "domain_unlock") {
		const session = await ctx.db.get("sessions", moment.sessionId);
		const unlock = session?.domainUnlock;
		return !unlock || unlock.seenAt !== undefined;
	}
	for (const id of moment.achievementIds) {
		const row = await ctx.db.get("user_achievements", id);
		if (!row || row.seenAt !== undefined) {
			return true;
		}
	}
	return false;
}

type Recheck =
	| { kind: "held"; reason: SuppressedReason }
	/** The person may still be reached, but not on this delivery's channel. */
	| { kind: "closed"; reason: IneligibilityReason };

async function heldSince(
	ctx: MutationCtx,
	delivery: Doc<"outreach_deliveries">,
	outreach: Doc<"outreach">
): Promise<Recheck | null> {
	if (outreach.followUpId) {
		const card = await ctx.db.get("follow_up_cards", outreach.followUpId);
		const waiting =
			outreach.intent === "nudge"
				? card?.status === "pending"
				: isCardOpen(card);
		if (!waiting) {
			return { kind: "held", reason: "card_closed" };
		}
		if (card && (await waitsItsTurn(ctx, card, Date.now()))) {
			return { kind: "held", reason: "waits_its_turn" };
		}
	}
	if (outreach.moment?.kind === "memory_item") {
		const now = Date.now();
		if (outreach.moment.until !== undefined && now > outreach.moment.until) {
			return { kind: "held", reason: "moment_passed" };
		}
		const access = await memoryAccess(
			ctx,
			outreach.emotionalProfileId,
			"eventCheckIn"
		);
		if (!(await reachableItem(ctx, access, outreach.moment.itemId, now))) {
			return { kind: "held", reason: "memory_gone" };
		}
		if (
			outreach.moment.cameBackFrom !== undefined &&
			(await cameBackSince(
				ctx,
				outreach.emotionalProfileId,
				outreach.moment.cameBackFrom
			))
		) {
			return { kind: "held", reason: "came_back" };
		}
	} else if (outreach.moment?.kind === "kept_question") {
		const reason = await reminderHeld(ctx, outreach.moment.keptId, Date.now());
		if (reason) {
			return { kind: "held", reason };
		}
		// A retry skips the person's gates below, and this one must stop when they say so.
		const notifications = await loadNotifications(
			ctx,
			outreach.emotionalProfileId
		);
		if (!intentAllowed(outreach.intent, notifications)) {
			return { kind: "held", reason: "toggle_off" };
		}
	} else if (outreach.moment && (await momentSeen(ctx, outreach.moment))) {
		return { kind: "held", reason: "moment_seen" };
	}
	if (await accountDeleted(ctx, outreach.emotionalProfileId)) {
		return { kind: "held", reason: "account_deleted" };
	}
	if (outreach.sendAt === undefined || delivery.attempts > 0) {
		return null;
	}
	const gates = await personGates(ctx, outreach, Date.now());
	if (gates.held) {
		return { kind: "held", reason: gates.held };
	}
	const closed = await channelIneligibility(
		ctx,
		delivery.channel,
		outreach,
		gates.profile,
		gates.notifications
	);
	return closed ? { kind: "closed", reason: closed } : null;
}

/**
 * An event check-in about to go opens its card first (#1249), once: a retry
 * or a fallback channel carries the same card.
 */
async function withCheckInCard(
	ctx: MutationCtx,
	outreach: Doc<"outreach">
): Promise<Doc<"outreach">> {
	if (outreach.followUpId) {
		return outreach;
	}
	const followUpId = await openEventCheckInCard(ctx, outreach);
	if (!followUpId) {
		return outreach;
	}
	await ctx.db.patch("outreach", outreach._id, { followUpId });
	return { ...outreach, followUpId };
}

async function claim(
	ctx: MutationCtx,
	deliveryId: Id<"outreach_deliveries">
): Promise<{
	adapter: ChannelAdapter;
	delivery: Doc<"outreach_deliveries">;
	outreach: Doc<"outreach">;
} | null> {
	const delivery = await ctx.db.get("outreach_deliveries", deliveryId);
	if (delivery?.status !== "queued") {
		return null;
	}
	const outreach = await ctx.db.get("outreach", delivery.outreachId);
	const adapter = ADAPTERS[delivery.channel];
	if (!(outreach && adapter)) {
		await finish(ctx, deliveryId, "failed", { kind: "permanent" });
		return null;
	}

	const recheck = await heldSince(ctx, delivery, outreach);
	if (recheck) {
		await ctx.db.patch("outreach_deliveries", deliveryId, {
			finishedAt: Date.now(),
			status: "canceled",
		});
		if (recheck.kind === "closed" && (await fallBackOnce(ctx, delivery))) {
			return null;
		}
		await ctx.db.patch("outreach", outreach._id, {
			outcome: "suppressed",
			suppressedReason: recheck.kind === "held" ? recheck.reason : "no_channel",
		});
		return null;
	}

	const attempts = delivery.attempts + 1;
	await ctx.db.patch("outreach_deliveries", deliveryId, {
		attempts,
		status: "sending",
	});
	return {
		adapter,
		delivery: { ...delivery, attempts, status: "sending" },
		outreach: await withCheckInCard(ctx, outreach),
	};
}

async function settle(
	ctx: MutationCtx,
	delivery: Doc<"outreach_deliveries">,
	attempt: Attempt,
	sentSince?: number
): Promise<void> {
	if (attempt.ok) {
		const now = Date.now();
		await ctx.db.patch("outreach_deliveries", delivery._id, {
			...attempt.receipt,
			error: undefined,
			finishedAt: now,
			sentAt: now,
			status: "sent",
		});
		await ADAPTERS[delivery.channel]?.afterSent?.(ctx, delivery._id, sentSince);
		await markCheckInSent(ctx, delivery.outreachId);
		await captureDelivery(ctx, delivery, { status: "delivered" });
		return;
	}
	const { afterMs, ...recorded } = attempt.error;
	if (recorded.kind === "retry" && delivery.attempts < MAX_ATTEMPTS) {
		await ctx.db.patch("outreach_deliveries", delivery._id, {
			error: recorded,
			status: "queued",
		});
		await schedule(ctx, delivery.channel, delivery._id, {
			runAfter: afterMs ?? DEFAULT_RETRY_MS,
		});
		return;
	}
	await finish(
		ctx,
		delivery._id,
		recorded.kind === "unreachable" ? "unreachable" : "failed",
		recorded
	);
}

export const deliver = internalMutation({
	args: { deliveryId: v.id("outreach_deliveries") },
	handler: async (ctx, { deliveryId }) => {
		const claimed = await claim(ctx, deliveryId);
		if (!claimed) {
			return null;
		}
		const { adapter, delivery, outreach } = claimed;
		if (adapter.runtime === "action") {
			await ctx.db.patch("outreach_deliveries", deliveryId, {
				status: "queued",
			});
			await schedule(ctx, delivery.channel, deliveryId, {});
			return null;
		}
		let attempt: Attempt;
		try {
			attempt = {
				ok: true,
				receipt: await adapter.send(ctx, delivery, outreach),
			};
		} catch (error) {
			if (!(error instanceof ChannelError)) {
				throw error;
			}
			attempt = failedAttempt(error);
		}
		await settle(ctx, delivery, attempt);
		return null;
	},
	returns: v.null(),
});

export const claimForAction = internalMutation({
	args: { deliveryId: v.id("outreach_deliveries") },
	handler: async (ctx, { deliveryId }) => {
		const claimed = await claim(ctx, deliveryId);
		if (!claimed) {
			return null;
		}
		const { adapter, delivery, outreach } = claimed;
		if (adapter.runtime !== "action") {
			await finish(ctx, deliveryId, "failed", { kind: "permanent" });
			return null;
		}
		try {
			return {
				channel: delivery.channel,
				prepared: await adapter.prepare(ctx, delivery, outreach),
			};
		} catch (error) {
			if (!(error instanceof ChannelError)) {
				throw error;
			}
			await settle(ctx, delivery, failedAttempt(error));
			return null;
		}
	},
	returns: v.union(
		v.null(),
		v.object({ channel: outreachChannelValidator, prepared: v.any() })
	),
});

export const settleAttempt = internalMutation({
	args: {
		attempt: attemptValidator,
		channel: v.optional(outreachChannelValidator),
		deliveryId: v.id("outreach_deliveries"),
		sentSince: v.optional(v.number()),
	},
	handler: async (ctx, { attempt, channel, deliveryId, sentSince }) => {
		const delivery = await ctx.db.get("outreach_deliveries", deliveryId);
		if (delivery?.status === "sending") {
			await settle(ctx, delivery, attempt, sentSince);
		} else if (!delivery && attempt.ok && channel && sentSince !== undefined) {
			await ADAPTERS[channel]?.afterLost?.(ctx, attempt.receipt, sentSince);
		}
		return null;
	},
	returns: v.null(),
});

export const deliverAction = internalAction({
	args: { deliveryId: v.id("outreach_deliveries") },
	handler: async (ctx, { deliveryId }) => {
		const sentSince = Date.now();
		const claimed = await ctx.runMutation(
			internal.outreach.deliver.claimForAction,
			{ deliveryId }
		);
		if (claimed === null) {
			return null;
		}
		const adapter = ADAPTERS[claimed.channel];
		if (adapter?.runtime !== "action") {
			throw new Error("No action adapter for a claimed delivery.");
		}
		let attempt: Attempt;
		try {
			attempt = {
				ok: true,
				receipt: await adapter.send(ctx, claimed.prepared),
			};
		} catch (error) {
			if (!(error instanceof ChannelError)) {
				throw error;
			}
			attempt = failedAttempt(error);
		}
		await ctx.runMutation(internal.outreach.deliver.settleAttempt, {
			attempt,
			channel: claimed.channel,
			deliveryId,
			sentSince,
		});
		return null;
	},
	returns: v.null(),
});

export const onDeliveryComplete = internalMutation({
	args: vOnCompleteArgs(v.object({ deliveryId: v.id("outreach_deliveries") })),
	handler: async (ctx, { context, result }) => {
		const delivery = await ctx.db.get(
			"outreach_deliveries",
			context.deliveryId
		);
		if (delivery?.status === "sending" && result.kind === "failed") {
			await ctx.db.patch("outreach_deliveries", delivery._id, {
				error: { kind: "permanent" },
				finishedAt: Date.now(),
				status: "failed",
			});
			await captureDelivery(ctx, delivery, {
				kind: "permanent",
				status: "failed",
			});
			return null;
		}
		if (delivery?.status !== "queued") {
			return null;
		}
		if (result.kind === "failed") {
			await finish(ctx, delivery._id, "failed", { kind: "permanent" });
		} else if (result.kind === "canceled") {
			await ctx.db.patch("outreach_deliveries", delivery._id, {
				finishedAt: Date.now(),
				status: "canceled",
			});
		}
		return null;
	},
	returns: v.null(),
});

async function finish(
	ctx: MutationCtx,
	deliveryId: Id<"outreach_deliveries">,
	status: "failed" | "unreachable",
	error: { kind: ChannelErrorKind; code?: string }
) {
	await ctx.db.patch("outreach_deliveries", deliveryId, {
		error,
		finishedAt: Date.now(),
		status,
	});
	const delivery = await ctx.db.get("outreach_deliveries", deliveryId);
	if (delivery) {
		await captureDelivery(ctx, delivery, {
			kind: error.kind,
			status: "failed",
		});
		await fallBackOnce(ctx, delivery);
	}
}

async function fallBackOnce(
	ctx: MutationCtx,
	failed: Doc<"outreach_deliveries">
): Promise<boolean> {
	const deliveries = await ctx.db
		.query("outreach_deliveries")
		.withIndex("by_outreach", (q) => q.eq("outreachId", failed.outreachId))
		.take(MAX_DELIVERIES_PER_OUTREACH);
	if (deliveries.some((d) => d.isFallback)) {
		return false;
	}
	const outreach = await ctx.db.get("outreach", failed.outreachId);
	const profile =
		outreach &&
		(await ctx.db.get("emotional_profiles", outreach.emotionalProfileId));
	if (!(outreach && profile)) {
		return false;
	}
	const channel = await pickChannel(
		ctx,
		outreach,
		profile,
		await loadNotifications(ctx, outreach.emotionalProfileId),
		deliveries.map((d) => d.channel)
	);
	if (!channel) {
		return false;
	}
	await startDelivery(ctx, {
		channel,
		isFallback: true,
		outreachId: outreach._id,
	});
	return true;
}
