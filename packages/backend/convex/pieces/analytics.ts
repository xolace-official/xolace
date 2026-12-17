/**
 * What pieces tell PostHog (#1011): the one way the server's piece code
 * talks to it, so the team can read whether pieces work. The app captures
 * taps, screens and playback in `apps/mobile/src/lib/piece-analytics.ts`; no event
 * is sent from both sides. `distinctId` is the maker's emotional profile
 * id, as the app's identity is.
 *
 * Never sent: the description, the lyrics, a title (ElevenLabs' or a
 * rename), the sections or plan text, anything from a session or its
 * Understanding, a `sessionId`, or any text a person wrote, even hashed.
 * Only enums, booleans, numbers and the opaque `pieceId`. A crisis stays
 * out of PostHog entirely: no event carries it, and `capturePiece` drops
 * any that would. Each event's keys are allowlisted below, and anything
 * else is dropped before it leaves. Rules for every feature:
 * `.agents/rules/analytics.md`.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { posthog } from "../posthog";
import type { GenerateOutcome } from "./make";
import type { PieceFailure, PieceRefusalKind } from "./validators";

type Plan = "free" | "plus";

/** How long a piece took from the tap to ready, coarsely. */
type WaitBucket = "under_1m" | "1m_2m" | "2m_5m" | "5m_15m" | "over_15m";

/** How old a ready piece was when its maker deleted it, coarsely. */
type AgeBucket = "under_1h" | "1h_1d" | "1d_7d" | "7d_30d" | "over_30d";

/** Why a tap held nothing before any words were checked. */
export type BlockedReason =
	| "insufficient_credits"
	| "making_one"
	| "daily_cap"
	/** The day's words checks are spent (#1002), made or not. */
	| "checks_spent"
	| "paused";

/** A refusal PostHog may see: every kind but a crisis. */
type RefusedKind = Exclude<PieceRefusalKind, "crisis">;

interface PieceEvents {
	piece_blocked: { length_s: number; plan: Plan; reason: BlockedReason };
	piece_deleted: {
		age_bucket: AgeBucket;
		pieceId: Id<"pieces">;
		played: boolean;
	};
	piece_failed: {
		kind: "elevenlabs" | "timeout" | "storage" | "sweep";
		length_s: number;
		pieceId: Id<"pieces">;
		plan: Plan;
	};
	piece_notice_sent: {
		outcome: "ready" | "failed";
		/** Left out when the push went. */
		suppressed?: "pieces_off" | "notifications_off" | "no_device";
	};
	piece_ready: {
		/** It came back short enough to be charged less than its price. */
		duration_short: boolean;
		length_s: number;
		pieceId: Id<"pieces">;
		plan: Plan;
		price: number;
		wait_bucket: WaitBucket;
	};
	piece_refused: { kind: RefusedKind; length_s: number; plan: Plan };
	piece_renamed: { pieceId: Id<"pieces"> };
	piece_started: {
		edited_description: boolean;
		edited_lyrics: boolean;
		edited_sections: boolean;
		instrumental: boolean;
		length_s: number;
		lyrics: "none" | "own" | "drafted";
		made_again: boolean;
		origin: "make_tab" | "kindling";
		pieceId: Id<"pieces">;
		plan: Plan;
		price: number;
		/** Made from a section plan (#1001) the maker shaped. */
		sections_edited: boolean;
		words_reused: boolean;
	};
}
export type PieceEvent = keyof PieceEvents;

/**
 * Every key each event may carry. The `satisfies` keeps it in step with the
 * types above: a key added there and not here fails to compile.
 */
export const PIECE_EVENT_KEYS = {
	piece_blocked: ["length_s", "plan", "reason"],
	piece_deleted: ["age_bucket", "pieceId", "played"],
	piece_failed: ["kind", "length_s", "pieceId", "plan"],
	piece_notice_sent: ["outcome", "suppressed"],
	piece_ready: [
		"duration_short",
		"length_s",
		"pieceId",
		"plan",
		"price",
		"wait_bucket",
	],
	piece_refused: ["kind", "length_s", "plan"],
	piece_renamed: ["pieceId"],
	piece_started: [
		"edited_description",
		"edited_lyrics",
		"edited_sections",
		"instrumental",
		"length_s",
		"lyrics",
		"made_again",
		"origin",
		"pieceId",
		"plan",
		"price",
		"sections_edited",
		"words_reused",
	],
} as const satisfies {
	[E in PieceEvent]: readonly (keyof PieceEvents[E])[];
};

/** The one value no piece event may ever carry. */
const CRISIS = "crisis";

type SchedulerCtx = Parameters<typeof posthog.capture>[0];

/**
 * Sends one piece event about a maker. `properties` may be a function, so
 * reading what an event needs (the plan, say) fails with the event, never
 * with the write it rides in: analytics never rolls back what it measures.
 * Keys outside the event's allowlist are dropped, and an event carrying a
 * crisis anywhere is never sent.
 */
export async function capturePiece<E extends PieceEvent>(
	ctx: SchedulerCtx,
	event: E,
	maker: Id<"emotional_profiles">,
	properties: PieceEvents[E] | (() => Promise<PieceEvents[E]>)
): Promise<void> {
	try {
		const given =
			typeof properties === "function" ? await properties() : properties;
		const allowed: readonly string[] = PIECE_EVENT_KEYS[event];
		const kept: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(given)) {
			if (value === CRISIS) {
				return;
			}
			if (value !== undefined && allowed.includes(key)) {
				kept[key] = value;
			}
		}
		await posthog.capture(ctx, { distinctId: maker, event, properties: kept });
	} catch (error) {
		console.error(`[pieces] ${event} capture failed`, error);
	}
}

/** The maker's plan, as analytics names it. */
export async function planOf(
	ctx: QueryCtx,
	maker: Id<"emotional_profiles">
): Promise<Plan> {
	const profile = await ctx.db.get("emotional_profiles", maker);
	return profile && (await hasPremium(ctx, profile)) ? "plus" : "free";
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function waitBucketOf(waitedMs: number): WaitBucket {
	if (waitedMs < MINUTE_MS) {
		return "under_1m";
	}
	if (waitedMs < 2 * MINUTE_MS) {
		return "1m_2m";
	}
	if (waitedMs < 5 * MINUTE_MS) {
		return "2m_5m";
	}
	return waitedMs < 15 * MINUTE_MS ? "5m_15m" : "over_15m";
}

export function ageBucketOf(ageMs: number): AgeBucket {
	if (ageMs < HOUR_MS) {
		return "under_1h";
	}
	if (ageMs < DAY_MS) {
		return "1h_1d";
	}
	if (ageMs < 7 * DAY_MS) {
		return "1d_7d";
	}
	return ageMs < 30 * DAY_MS ? "7d_30d" : "over_30d";
}

/** Why a failure happened, as the dashboard names it. */
const FAILED_KIND = {
	provider: "elevenlabs",
	storage: "storage",
	swept: "sweep",
	timeout: "timeout",
} as const satisfies Record<PieceFailure, PieceEvents["piece_failed"]["kind"]>;

/** `piece_failed` for a piece that just failed. */
export async function captureFailed(
	ctx: MutationCtx,
	piece: Doc<"pieces">,
	kind: PieceFailure
): Promise<void> {
	await capturePiece(
		ctx,
		"piece_failed",
		piece.emotionalProfileId,
		async () => ({
			kind: FAILED_KIND[kind],
			length_s: piece.lengthS,
			pieceId: piece._id,
			plan: await planOf(ctx, piece.emotionalProfileId),
		})
	);
}

/**
 * `piece_refused` for words that won't become a piece: Xolace's check or
 * ElevenLabs. A crisis sends nothing; it lives only in staff's count and
 * the escalation event, and funnels see it as a piece that didn't start.
 */
export async function captureRefused(
	ctx: MutationCtx,
	maker: Id<"emotional_profiles">,
	kind: PieceRefusalKind,
	lengthS: number
): Promise<void> {
	if (kind === CRISIS) {
		return;
	}
	await capturePiece(ctx, "piece_refused", maker, async () => ({
		kind,
		length_s: lengthS,
		plan: await planOf(ctx, maker),
	}));
}

/** The generate outcomes that are a block, by the reason PostHog sees. */
const BLOCKED_BY: Partial<Record<GenerateOutcome, BlockedReason>> = {
	busy: "making_one",
	checksSpent: "checks_spent",
	limit: "daily_cap",
	paused: "paused",
	short: "insufficient_credits",
};

/**
 * `piece_blocked` for a tap answered before any hold. A repeated tap, a
 * price that moved, or a stale tap is no block, and sends nothing.
 */
export async function captureBlocked(
	ctx: MutationCtx,
	maker: Id<"emotional_profiles">,
	outcome: GenerateOutcome,
	lengthS: number
): Promise<void> {
	const reason = BLOCKED_BY[outcome];
	if (!reason) {
		return;
	}
	await capturePiece(ctx, "piece_blocked", maker, async () => ({
		length_s: lengthS,
		plan: await planOf(ctx, maker),
		reason,
	}));
}
