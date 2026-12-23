import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { internalQuery } from "../_generated/server";
import type { Dropped } from "../ai/paths/prompt";
import type { TrackSearchLog } from "../ai/paths/trackSearch";
import { getTier, type PremiumTier } from "../lib/premium";
import { posthog } from "../posthog";

/**
 * What the server tells PostHog about kindlings: made, notified, tended, closed.
 * The app sends taps and screens from `features/kindling/analytics.ts`. Events
 * and what they carry: `docs/analytics/kindling.md`. Rules for every feature:
 * `.agents/rules/analytics.md`.
 *
 * `tier` is on every event and no caller passes it: it is the user's plan as
 * the event is sent, since a kindling has none of its own (ADR 0021).
 */

type PathId = Id<"paths">;
type SessionId = Id<"sessions">;

/** Why a session that qualified got no kindling. */
export type NoShipReason =
	| "fewer_than_min_twigs"
	| "free_week_used"
	| "rate_limited";

interface Twig {
	actionType: string;
	/** What tended a music twig; older apps send none. */
	by?: "piece" | "track";
	order: number;
	pathId: PathId;
}

interface KindlingEvents {
	path_completed: { pathId: PathId; twigs: number };
	path_dismissed: { pathId: PathId };
	path_generated: {
		actionTypes: string[];
		historyKinds: string[];
		modelVersion: string;
		pathId: PathId;
		readFallback?: boolean;
		readSearch?: "ran" | "failed" | "skipped";
		readTopScore?: number;
		sessionId: SessionId;
		trackSearch: TrackSearchLog[];
		twigs: number;
		withheld: string[];
	};
	path_no_ship: {
		reason: NoShipReason;
		sessionId: SessionId;
		surviving: number;
	};
	path_notified: { pathId: PathId };
	path_replaced: { pathId: PathId; replacedBySessionId: SessionId };
	path_twig_dropped: Dropped & { sessionId: SessionId };
	step_completed: Twig;
	step_skipped: Twig;
}
type KindlingEvent = keyof KindlingEvents;

type KeysOf<E extends KindlingEvent> = Record<keyof KindlingEvents[E], true>;

const TWIG_KEYS = {
	actionType: true,
	by: true,
	order: true,
	pathId: true,
} as const;

/**
 * Every key each event may carry besides `tier`; any other is dropped. A key
 * added to a type above and not here fails to compile.
 *
 * The `sessionId`s and lists predate the rule against them, and stay so the
 * events compare with their own past. Don't add another.
 */
const KINDLING_EVENT_KEYS: { [E in KindlingEvent]: KeysOf<E> } = {
	path_completed: { pathId: true, twigs: true },
	path_dismissed: { pathId: true },
	path_generated: {
		actionTypes: true,
		historyKinds: true,
		modelVersion: true,
		pathId: true,
		readFallback: true,
		readSearch: true,
		readTopScore: true,
		sessionId: true,
		trackSearch: true,
		twigs: true,
		withheld: true,
	},
	path_no_ship: { reason: true, sessionId: true, surviving: true },
	path_notified: { pathId: true },
	path_replaced: { pathId: true, replacedBySessionId: true },
	path_twig_dropped: { actionType: true, reason: true, sessionId: true },
	step_completed: TWIG_KEYS,
	step_skipped: TWIG_KEYS,
};

/** A crisis never reaches PostHog, in any form: such an event isn't sent at all. */
const CRISIS = "crisis";

/**
 * Sends one kindling event, with the user's `tier` read now. Works from a
 * mutation or an action. A failure is logged and never reaches the caller.
 */
export async function captureKindling<E extends KindlingEvent>(
	ctx: MutationCtx | ActionCtx,
	event: E,
	profileId: Id<"emotional_profiles">,
	properties: KindlingEvents[E]
): Promise<void> {
	try {
		const kept: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(properties)) {
			if (value === CRISIS) {
				return;
			}
			if (
				value !== undefined &&
				Object.hasOwn(KINDLING_EVENT_KEYS[event], key)
			) {
				kept[key] = value;
			}
		}
		const tier = await tierNow(ctx, profileId);
		await posthog.capture(ctx, {
			distinctId: profileId,
			event,
			properties: tier ? { ...kept, tier } : kept,
		});
	} catch (error) {
		console.error(`[kindling] ${event} capture failed`, error);
	}
}

/** The user's plan, or null when it can't be read: never a guess. */
async function tierNow(
	ctx: MutationCtx | ActionCtx,
	profileId: Id<"emotional_profiles">
): Promise<PremiumTier | null> {
	try {
		return "db" in ctx
			? await readTier(ctx, profileId)
			: await ctx.runQuery(internal.paths.analytics.tierOf, { profileId });
	} catch (error) {
		console.error("[kindling] plan not read for an event", error);
		return null;
	}
}

async function readTier(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<PremiumTier | null> {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	return profile && (await getTier(ctx, profile)).tier;
}

/** `readTier` for an action, which can't read the database itself. */
export const tierOf = internalQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: (ctx, args): Promise<PremiumTier | null> =>
		readTier(ctx, args.profileId),
	returns: v.union(v.literal("free"), v.literal("plus"), v.null()),
});
