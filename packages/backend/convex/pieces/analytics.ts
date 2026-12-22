import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { posthog } from "../posthog";
import type { GenerateOutcome } from "./make";
import type { PieceFailure, PieceRefusalKind } from "./validators";

type Plan = "free" | "plus";

type WaitBucket = "under_1m" | "1m_2m" | "2m_5m" | "5m_15m" | "over_15m";

type AgeBucket = "under_1h" | "1h_1d" | "1d_7d" | "7d_30d" | "over_30d";

export type BlockedReason =
	| "insufficient_credits"
	| "making_one"
	| "daily_cap"
	| "checks_spent"
	| "paused";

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
		suppressed?: "pieces_off" | "notifications_off" | "no_device";
	};
	piece_ready: {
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
		origin: "make_tab" | "kindling" | "kit";
		pieceId: Id<"pieces">;
		plan: Plan;
		price: number;
		sections_edited: boolean;
		words_reused: boolean;
	};
}
export type PieceEvent = keyof PieceEvents;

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

const CRISIS = "crisis";

type SchedulerCtx = Parameters<typeof posthog.capture>[0];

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

const FAILED_KIND = {
	provider: "elevenlabs",
	storage: "storage",
	swept: "sweep",
	timeout: "timeout",
} as const satisfies Record<PieceFailure, PieceEvents["piece_failed"]["kind"]>;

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

const BLOCKED_BY: Partial<Record<GenerateOutcome, BlockedReason>> = {
	busy: "making_one",
	checksSpent: "checks_spent",
	limit: "daily_cap",
	paused: "paused",
	short: "insufficient_credits",
};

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
