/**
 * Talk time (#596): credits (1 credit = 1 s), refilled monthly to the
 * allotment since #966 (was 15 min a week, #582). Every ledger read and
 * write goes through credits/credits.ts, which also holds the period and
 * forfeit rules.
 *
 * A talk holds its ceiling at start, then the post-call webhook charges
 * the connected duration ElevenLabs reports and gives the rest back. Holds
 * are per opening (the talk, or a "Say more" reopening, #604), not
 * conversation: the conversation id arrives after the hold.
 */
import { v } from "convex/values";
import { internalMutation, query } from "../_generated/server";
import {
	readCredits,
	refill,
	releaseHold,
	settleHold,
} from "../credits/credits";
import { requireAuth } from "../lib/auth";
import { hasPremium } from "../lib/premium";
import { posthog } from "../posthog";
import { attachTo, chargeFor } from "./openings";

// Webhook retries stop after ~40.5 min and the agent's backstop is 26 min.
const SWEEP_AFTER_MS = 2 * 60 * 60 * 1000;
const ALERT_AFTER_S = 16 * 60;
const BATCH = 100;

/**
 * Seconds for the door, consent card, mirror and settings of builds before
 * #966; new builds read `credits.balance.mine`. Null off Plus (until #967).
 * Contract kept for shipped builds (store-gap): `secondsLeft` is the credit
 * balance, which can now exceed the old weekly 900; `resetsAt` is the next
 * monthly refill in the profile's timezone. `now` comes from the client (a
 * query must not read the clock) and is re-sent once `resetsAt` has passed.
 * Display only: every write refills on the server's clock. `week` is the
 * period's first day ("YYYY-MM-01"), kept for its type; no shipped UI reads it.
 * `settling`: a talk has ended but its charge hasn't landed, so the number is
 * low for now.
 */
export const left = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const { profile } = await requireAuth(ctx);
		if (!(await hasPremium(ctx, profile))) {
			return null;
		}
		const { balance, period, refillsAt, settling } = await readCredits(
			ctx,
			profile,
			now
		);
		return {
			resetsAt: refillsAt,
			secondsLeft: balance,
			settling,
			week: period,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			resetsAt: v.number(),
			secondsLeft: v.number(),
			settling: v.boolean(),
			week: v.string(),
		})
	),
});

/**
 * The post-call webhook's charge: the connected duration, capped at what was
 * reserved. Idempotent: the open row goes with the first delivery.
 */
export const settle = internalMutation({
	args: {
		conversationId: v.string(),
		durationS: v.number(),
		// The extra body ElevenLabs echoes back, so a talk the client never
		// attached is still charged. `sessionId` is untrusted: the key must match.
		talk: v.optional(v.object({ sessionId: v.string(), talkKey: v.string() })),
	},
	handler: async (ctx, { conversationId, durationS, talk }) => {
		const found = await chargeFor(ctx, conversationId, talk);
		if (!found) {
			return null;
		}
		const { session, row } = found;
		// The echoed key proves the opening: attach here, else a talk the app
		// never attached is never pending and its provider copy stays forever.
		// Before the charge check: an idle close may have released its row.
		if (
			talk &&
			(row?.talkKey === talk.talkKey || session.talkKey === talk.talkKey)
		) {
			await attachTo(ctx, session, talk.talkKey, conversationId);
		}
		// Settled already (a redelivery), or released.
		if (!row) {
			return null;
		}

		// No talk extends past its ceiling, crisis included (#581).
		if (durationS > ALERT_AFTER_S) {
			console.error("[talk] alert: talk past 16 min", session._id, durationS);
			await posthog.capture(ctx, {
				distinctId: session.emotionalProfileId,
				event: "talk_duration_alert",
				properties: { durationS, sessionId: session._id },
			});
		}
		await settleHold(ctx, row, Math.ceil(durationS), Date.now());
		return null;
	},
	returns: v.null(),
});

/** Cron: releases reservations whose webhook never arrived. */
export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		// ponytail: 100 per hourly run, no reschedule; fine while lost webhooks are rare.
		const stale = await ctx.db
			.query("talk_charges")
			.withIndex("by_startedAt", (q) => q.lt("startedAt", now - SWEEP_AFTER_MS))
			.take(BATCH);
		for (const row of stale) {
			await refill(ctx, row.emotionalProfileId, now);
			await releaseHold(ctx, row, now);
		}
		return null;
	},
	returns: v.null(),
});
