import { v } from "convex/values";
import { internalMutation, query } from "../_generated/server";
import { TALK_FREE_UNDER_S } from "../credits/config";
import {
	readCredits,
	refill,
	releaseHold,
	settleHold,
} from "../credits/credits";
import { recordUnreportedTalk } from "../credits/usage";
import { requireAuth } from "../lib/auth";
import { hasPremium } from "../lib/premium";
import { posthog } from "../posthog";
import { attachTo, chargeFor, hasConnected } from "./openings";

const SWEEP_AFTER_MS = 2 * 60 * 60 * 1000;
const ALERT_AFTER_S = 16 * 60;
const BATCH = 100;

/**
 * Seconds for the door, consent card, mirror and settings of builds before
 * #966; new builds read `credits.balance.mine`. Still null off Plus.
 * `secondsLeft` is the credit total, purchased credits included, which can
 * exceed the old weekly 900; `resetsAt` is the next monthly refill in the
 * profile's timezone. `now` comes from the client (a query must not read the
 * clock) and is re-sent once `resetsAt` has passed. Display only. `week` is
 * the period's first day ("YYYY-MM-01"); no shipped UI reads it.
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
		const { period, refillsAt, settling, total } = await readCredits(
			ctx,
			profile,
			now
		);
		return {
			resetsAt: refillsAt,
			secondsLeft: total,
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

const talkCharge = (durationS: number) =>
	durationS < TALK_FREE_UNDER_S ? 0 : Math.ceil(durationS);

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
		if (
			talk &&
			(row?.talkKey === talk.talkKey || session.talkKey === talk.talkKey)
		) {
			await attachTo(ctx, session, talk.talkKey, conversationId);
		}
		if (!row) {
			return null;
		}

		if (durationS > ALERT_AFTER_S) {
			console.error("[talk] alert: talk past 16 min", session._id, durationS);
			await posthog.capture(ctx, {
				distinctId: session.emotionalProfileId,
				event: "talk_duration_alert",
				properties: { durationS, sessionId: session._id },
			});
		}
		await settleHold(ctx, row, {
			now: Date.now(),
			talkedS: Math.ceil(durationS),
			used: talkCharge(durationS),
		});
		return null;
	},
	returns: v.null(),
});

export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const stale = await ctx.db
			.query("talk_charges")
			.withIndex("by_startedAt", (q) => q.lt("startedAt", now - SWEEP_AFTER_MS))
			.take(BATCH);
		for (const row of stale) {
			await refill(ctx, row.emotionalProfileId, now);
			await releaseHold(ctx, row, now);
			const profile = await ctx.db.get(
				"emotional_profiles",
				row.emotionalProfileId
			);
			if (profile && (await hasConnected(ctx, row))) {
				await recordUnreportedTalk(ctx, profile, row.startedAt);
			}
		}
		return null;
	},
	returns: v.null(),
});
