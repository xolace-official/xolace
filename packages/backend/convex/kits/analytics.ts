import type { Doc, Id } from "../_generated/dataModel";
import { posthog } from "../posthog";
import type { InstallSource, MakerType } from "./validators";

/**
 * Support kits' server events (#1223). Never a kit id, need, item name, maker
 * or note: coarse properties only. Per-kit numbers come from Convex.
 */

type KitSource = "shelf" | "link_only";

interface KitEvents {
	kit_installed: {
		install_source: InstallSource;
		item_count: number;
		kit_source: KitSource;
		maker_type: MakerType;
	};
}
type KitEvent = keyof KitEvents;

export const KIT_EVENT_KEYS = {
	kit_installed: ["install_source", "item_count", "kit_source", "maker_type"],
} as const satisfies {
	[E in KitEvent]: readonly (keyof KitEvents[E])[];
};

const CRISIS = "crisis";

type SchedulerCtx = Parameters<typeof posthog.capture>[0];

/** Drops unknown keys and non-scalar values; a failed capture never fails the write. */
export async function captureKit<E extends KitEvent>(
	ctx: SchedulerCtx,
	event: E,
	profileId: Id<"emotional_profiles">,
	properties: KitEvents[E]
): Promise<void> {
	try {
		const allowed: readonly string[] = KIT_EVENT_KEYS[event];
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
		console.error(`[kits] ${event} capture failed`, error);
	}
}

/** A kit that was never on the shelf is link-only. */
export const kitSourceOf = (kit: Pick<Doc<"kits">, "shelf">): KitSource =>
	kit.shelf === "none" ? "link_only" : "shelf";
