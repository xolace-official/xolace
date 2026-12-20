import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { posthog } from "../posthog";

/**
 * Memory's PostHog events (#1223). Tools are memory's feature, so `tool_used`
 * lives here for every tool, the person's own and kit ones. Never a kit id,
 * need, item name, maker or note: coarse properties only.
 */

export type Plan = "free" | "plus";

export type ToolItemKind =
	| "exercise"
	| "track"
	| "read"
	| "xolacer"
	| "piece"
	| "vent"
	| "reflection"
	| "plain";

export type UsedSignal =
	| "exercise_finished"
	| "read_finished"
	| "read_helped"
	| "track_listened"
	| "xolacer_requested"
	| "vent_finished"
	| "reflection_mirrored"
	| "timer_done"
	| "reached_out"
	| "did_it";

interface MemoryEvents {
	tool_used: {
		from_stress_experiment: boolean;
		item_kind: ToolItemKind;
		kit_source?: "shelf" | "link_only";
		maker_type?: "team" | "xolacer" | "partner" | "user";
		origin: "own" | "kit";
		plan: Plan;
		signal: UsedSignal;
	};
}
type MemoryEvent = keyof MemoryEvents;

export const MEMORY_EVENT_KEYS = {
	tool_used: [
		"from_stress_experiment",
		"item_kind",
		"kit_source",
		"maker_type",
		"origin",
		"plan",
		"signal",
	],
} as const satisfies {
	[E in MemoryEvent]: readonly (keyof MemoryEvents[E])[];
};

const CRISIS = "crisis";

type SchedulerCtx = Parameters<typeof posthog.capture>[0];

/** Drops unknown keys and non-scalar values; a failed capture never fails the write. */
export async function captureMemory<E extends MemoryEvent>(
	ctx: SchedulerCtx,
	event: E,
	profileId: Id<"emotional_profiles">,
	properties: MemoryEvents[E]
): Promise<void> {
	try {
		const allowed: readonly string[] = MEMORY_EVENT_KEYS[event];
		const kept: Record<string, string | number | boolean> = {};
		for (const [key, value] of Object.entries(properties)) {
			// A backstop: no property here can name a crisis, and none may.
			if (String(value) === CRISIS) {
				return;
			}
			if (
				allowed.includes(key) &&
				(typeof value === "string" ||
					typeof value === "number" ||
					typeof value === "boolean")
			) {
				kept[key] = value;
			}
		}
		await posthog.capture(ctx, {
			distinctId: profileId,
			event,
			properties: kept,
		});
	} catch (error) {
		console.error(`[memory] ${event} capture failed`, error);
	}
}

export async function planOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<Plan> {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	return profile && (await hasPremium(ctx, profile)) ? "plus" : "free";
}
