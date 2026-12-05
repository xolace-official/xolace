/**
 * What staff see of pieces (#1004): piece usage per UTC day and tier with
 * its estimated cost, failures and refusals by kind, the month so far
 * against the ceiling, and one maker's ready pieces. Facts and titles only:
 * nothing here returns a piece's audio, its link, its description, its
 * lyrics, its sections or its plan, and the returns validators would refuse
 * one. Goodwill for a broken piece is `admin/credits.grantGoodwill`, as is.
 */
import { v } from "convex/values";
import { PIECE_COST_PER_MINUTE_USD } from "../credits/config";
import { utcMonth } from "../credits/usage";
import { adminQuery } from "../lib/adminAuth";
import {
	ceilingMinutes,
	monthSeconds,
	PLAN_MINUTES,
	SECONDS_PER_MINUTE,
} from "../pieces/pause";
import { refusalsByDay } from "../pieces/refusals";
import { daysBack, failuresOn, usageOn } from "../pieces/usage";

/** Days the usage view shows: the last 30, today's included. */
const USAGE_DAYS = 30;
const MS_PER_MINUTE = 60_000;
const CENTS_PER_DOLLAR = 100;

const tier = v.union(v.literal("free"), v.literal("plus"));

/** Requested minutes priced at what ElevenLabs bills, to the cent. */
const estimatedCostUsd = (requestedMinutes: number) =>
	Math.round(requestedMinutes * PIECE_COST_PER_MINUTE_USD * CENTS_PER_DOLLAR) /
	CENTS_PER_DOLLAR;

/**
 * Piece usage for the 30 UTC days ending with `now`'s, newest first:
 * - `days`: for each day, a free row then a Plus row (the maker's tier when
 *   the piece was charged), with pieces made, minutes made (as long as they
 *   came back), minutes requested, credits charged and the estimated cost
 *   ($0.15 a requested minute);
 * - `failures`: pieces failed each day by kind, apart from the cost
 *   (nothing is charged for one);
 * - `refusals`: words turned away each day by kind, counts only;
 * - `month`: `now`'s UTC month so far against the ceiling, as Make counts
 *   it (pieces charged and held).
 * Days from before #1004 shipped read as zero. `now` comes from the
 * admin's browser.
 */
export const usage = adminQuery({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const days = daysBack(now, USAGE_DAYS);
		const made = await usageOn(ctx, days);
		return {
			days: made.map((d) => {
				const requestedMinutes = d.requestedSeconds / SECONDS_PER_MINUTE;
				return {
					credits: d.credits,
					day: d.day,
					estimatedCostUsd: estimatedCostUsd(requestedMinutes),
					minutesMade: d.madeMs / MS_PER_MINUTE,
					pieces: d.pieces,
					requestedMinutes,
					tier: d.tier,
				};
			}),
			failures: await failuresOn(ctx, days),
			month: {
				ceilingMinutes: await ceilingMinutes(ctx),
				minutes: (await monthSeconds(ctx, now)) / SECONDS_PER_MINUTE,
				month: utcMonth(now),
				planMinutes: PLAN_MINUTES,
			},
			refusals: await refusalsByDay(ctx, days),
		};
	},
	returns: v.object({
		days: v.array(
			v.object({
				credits: v.number(),
				day: v.string(),
				estimatedCostUsd: v.number(),
				minutesMade: v.number(),
				pieces: v.number(),
				requestedMinutes: v.number(),
				tier,
			})
		),
		failures: v.array(
			v.object({
				day: v.string(),
				provider: v.number(),
				storage: v.number(),
				swept: v.number(),
				timeout: v.number(),
			})
		),
		month: v.object({
			ceilingMinutes: v.number(),
			minutes: v.number(),
			month: v.string(),
			planMinutes: v.number(),
		}),
		refusals: v.array(
			v.object({
				content: v.number(),
				crisis: v.number(),
				day: v.string(),
				harmful: v.number(),
				names: v.number(),
				unavailable: v.number(),
			})
		),
	}),
});

/** A maker's ready pieces the view lists, newest first. */
const MAKER_PIECES_LIMIT = 50;

/**
 * One maker's ready pieces, newest first (the latest 50), for support: when
 * each was made, the length chosen, how long it came back, its price, state,
 * where it was started, the model and its title (the maker's own, if they
 * renamed it, else ElevenLabs'; null without either, since the stored
 * fallback title is the description's first words). Never its audio,
 * description, lyrics, sections or plan.
 */
export const makerPieces = adminQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) => {
		const pieces = await ctx.db
			.query("pieces")
			.withIndex("by_emotionalProfileId_and_state", (q) =>
				q.eq("emotionalProfileId", profileId).eq("state", "ready")
			)
			.order("desc")
			.take(MAKER_PIECES_LIMIT);
		return pieces
			.map((p) => ({
				durationMs: p.durationMs ?? null,
				lengthS: p.lengthS,
				madeAt: p.readyAt ?? p.requestedAt,
				modelId: p.modelId,
				origin: p.origin,
				pieceId: p._id,
				price: p.price,
				state: "ready" as const,
				title: p.renamedTitle ?? (p.songMetadata?.title?.trim() || null),
			}))
			.sort((a, b) => b.madeAt - a.madeAt);
	},
	returns: v.array(
		v.object({
			/** How long it came back; null only on a row missing it. */
			durationMs: v.union(v.number(), v.null()),
			lengthS: v.number(),
			madeAt: v.number(),
			modelId: v.string(),
			origin: v.union(v.literal("make"), v.literal("kindling")),
			pieceId: v.id("pieces"),
			price: v.number(),
			state: v.literal("ready"),
			title: v.union(v.string(), v.null()),
		})
	),
});
