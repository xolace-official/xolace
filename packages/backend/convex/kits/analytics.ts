import type { Doc, Id } from "../_generated/dataModel";
import type { AnchorAnswer } from "../followUps/anchors";
import { posthog } from "../posthog";
import type {
	ExperimentMoment,
	InstallSource,
	KitItem,
	MadeFrom,
	MakerType,
} from "./validators";

/**
 * Support kits' server events (#1223). Never a kit id, need, item name, maker
 * or note: coarse properties only. Per-kit numbers come from Convex.
 */

/** Where a made kit started. */
type MadeFromSent = Exclude<MadeFrom, "tools"> | "own_tools";

export const madeFromSent = (from: MadeFrom): MadeFromSent =>
	from === "tools" ? "own_tools" : from;

type KitSource = "shelf" | "link_only";

/** How long a kit was kept, banded so it never singles anyone out. */
type DaysInstalled = "under_1" | "1_to_6" | "7_to_29" | "30_to_89" | "90_plus";

const DAY_MS = 24 * 60 * 60 * 1000;

const DAY_BANDS: readonly [number, DaysInstalled][] = [
	[1, "under_1"],
	[7, "1_to_6"],
	[30, "7_to_29"],
	[90, "30_to_89"],
];

export function daysInstalledBand(installedMs: number): DaysInstalled {
	const days = installedMs / DAY_MS;
	return DAY_BANDS.find(([below]) => days < below)?.[1] ?? "90_plus";
}

interface KitEvents {
	kit_installed: {
		/** Unset when the app didn't say, or what it said can't be true. */
		install_source?: InstallSource;
		item_count: number;
		kit_source: KitSource;
		maker_type: MakerType;
	};
	kit_made: {
		from: MadeFromSent;
		/** Xolace offered it: kits that make themselves. */
		prompted: boolean;
	};
	/** Sent for review (#1244): that it happened, and nothing of what. */
	kit_submitted: Record<never, never>;
	kit_uninstalled: {
		days_installed: DaysInstalled;
		kit_source: KitSource;
		maker_type: MakerType;
	};
	/** One per offer (#1251), however it ends. */
	stress_experiment_ended: {
		/** When it was answered. */
		answer?: AnchorAnswer;
		how: "answered" | "dismissed" | "lapsed";
		/** Whether they finished the item. */
		tried: boolean;
	};
	/** An unasked kit item was shown (#1251). */
	stress_experiment_offered: {
		item_kind: KitItem["kind"];
		kit_source: KitSource;
		maker_type: MakerType;
		moment: ExperimentMoment;
		plan: "free" | "plus";
	};
}
type KitEvent = keyof KitEvents;

export const KIT_EVENT_KEYS = {
	kit_installed: ["install_source", "item_count", "kit_source", "maker_type"],
	kit_made: ["from", "prompted"],
	kit_submitted: [],
	kit_uninstalled: ["days_installed", "kit_source", "maker_type"],
	stress_experiment_ended: ["answer", "how", "tried"],
	stress_experiment_offered: [
		"item_kind",
		"kit_source",
		"maker_type",
		"moment",
		"plan",
	],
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
