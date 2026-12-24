import type { PostHog } from "posthog-react-native";
import type { PlusStatus } from "@/features/purchases/plus-status";

/**
 * What the app tells PostHog about support kits (#1223): screens and taps. What
 * the server decides (installed, made, a stress experiment) it sends itself; no
 * event is sent from both sides. Events and dashboard: `docs/analytics/kits.md`.
 *
 * Never sent: a kit id, a need, an item name, a maker or a note. Only the coarse
 * enums below. Each event's keys are allowlisted, anything else is dropped before
 * it leaves, and a failed capture never breaks the tap. Rules for every feature:
 * `.agents/rules/analytics.md`. Only a feature's data hook calls these.
 */

/** How the page was reached: Explore's shelf, a shared link, or "Your kits". */
export type KitPageFrom = "shelf" | "link" | "installed";
/** A shelf kit was reviewed; a link-only kit wasn't. */
export type KitSource = "shelf" | "link_only";
/** Settings' switch for every kit, or one kit's menu. */
export type KitSuggestionsScope = "all" | "one_kit";
export type KitMakerType = "team" | "xolacer" | "partner" | "user";

interface KitClientEvents {
	kit_link_shared: {
		kit_source: KitSource;
		/** They made it. */
		own_kit: boolean;
	};
	kit_page_opened: {
		from: KitPageFrom;
		kit_source: KitSource;
		maker_type: KitMakerType;
	};
	kit_suggestions_switched: {
		on: boolean;
		plan: "free" | "plus";
		scope: KitSuggestionsScope;
	};
}
type KitClientEvent = keyof KitClientEvents;

/**
 * Every key each event may carry. The `satisfies` keeps it in step with the
 * types above: a key added there and not here fails to compile.
 */
export const KIT_CLIENT_EVENT_KEYS = {
	kit_link_shared: ["kit_source", "own_kit"],
	kit_page_opened: ["from", "kit_source", "maker_type"],
	kit_suggestions_switched: ["on", "plan", "scope"],
} as const satisfies {
	[E in KitClientEvent]: readonly (keyof KitClientEvents[E])[];
};

type Capture = Pick<PostHog, "capture">;

/** Only the event's allowlisted keys with a value; the rest never leave. */
export function allowlisted<E extends KitClientEvent>(
	event: E,
	properties: KitClientEvents[E]
): Record<string, string | number | boolean> {
	const allowed: readonly string[] = KIT_CLIENT_EVENT_KEYS[event];
	const kept: Record<string, string | number | boolean> = {};
	for (const [key, value] of Object.entries(properties)) {
		if (
			allowed.includes(key) &&
			(typeof value === "string" ||
				typeof value === "number" ||
				typeof value === "boolean")
		) {
			kept[key] = value;
		}
	}
	return kept;
}

function capture<E extends KitClientEvent>(
	posthog: Capture,
	event: E,
	properties: KitClientEvents[E]
) {
	try {
		posthog.capture(event, allowlisted(event, properties));
	} catch (error) {
		console.error(`[kits] ${event} capture failed`, error);
	}
}

export const trackKitPageOpened = (
	posthog: Capture,
	page: { from: KitPageFrom; kitSource: KitSource; makerType: KitMakerType }
) =>
	capture(posthog, "kit_page_opened", {
		from: page.from,
		kit_source: page.kitSource,
		maker_type: page.makerType,
	});

/** A kit's link went out from the phone's share sheet (#1240): never the link. */
export const trackKitLinkShared = (
	posthog: Capture,
	{ kitSource, ownKit }: { kitSource: KitSource; ownKit: boolean }
) =>
	capture(posthog, "kit_link_shared", {
		kit_source: kitSource,
		own_kit: ownKit,
	});

/** Xolace's offers from their kits turned on or off (#1251), once their plan is known. */
export const trackKitSuggestionsSwitched = (
	posthog: Capture,
	{
		on,
		plan,
		scope,
	}: { on: boolean; plan: PlusStatus; scope: KitSuggestionsScope }
) => {
	if (plan !== "loading") {
		capture(posthog, "kit_suggestions_switched", { on, plan, scope });
	}
};
