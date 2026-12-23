import type { PostHog } from "posthog-react-native";

/**
 * What the app tells PostHog about a kindling: it opened, a twig was started,
 * and Today's quiet Xolace+ line on it was seen or tapped. What the server decides (made, notified, tended, closed) it sends
 * itself, from `convex/paths/analytics.ts`; no event is sent from both sides.
 * Events: `docs/analytics/kindling.md`; rules: `.agents/rules/analytics.md`.
 *
 * `tier` is the user's plan as the event is sent. While it is still loading the
 * event goes without it, neither held back nor called free. The Xolace+ line is
 * only ever a free user's, so its events carry no `tier`.
 */

type Tier = "free" | "plus";
/** Xolace+ status as the app knows it. */
type KnownPlan = Tier | "loading";

/** The line's name on its own events and on the paywall it opens. */
export const KINDLING_LINE = "kindling_line";
interface LineEvent {
	pathId: string;
	surface: typeof KINDLING_LINE;
}

interface KindlingClientEvents {
	path_opened: { pathId: string; tier?: Tier };
	plus_upsell_shown: LineEvent;
	plus_upsell_tapped: LineEvent;
	step_started: { actionType: string; pathId: string; tier?: Tier };
}
type KindlingClientEvent = keyof KindlingClientEvents;

/** Every key each event may carry; one added to a type and not here fails to compile. */
const KINDLING_CLIENT_EVENT_KEYS: {
	[E in KindlingClientEvent]: Record<keyof KindlingClientEvents[E], true>;
} = {
	path_opened: { pathId: true, tier: true },
	plus_upsell_shown: { pathId: true, surface: true },
	plus_upsell_tapped: { pathId: true, surface: true },
	step_started: { actionType: true, pathId: true, tier: true },
};

type Capture = Pick<PostHog, "capture">;

/** Only the event's own keys, with a plain value, leave the app. */
function capture<E extends KindlingClientEvent>(
	posthog: Capture,
	event: E,
	properties: KindlingClientEvents[E]
) {
	try {
		const kept: Record<string, string | number | boolean> = {};
		for (const [key, value] of Object.entries(properties)) {
			if (
				Object.hasOwn(KINDLING_CLIENT_EVENT_KEYS[event], key) &&
				(typeof value === "string" ||
					typeof value === "number" ||
					typeof value === "boolean")
			) {
				kept[key] = value;
			}
		}
		posthog.capture(event, kept);
	} catch (error) {
		console.error(`[kindling] ${event} capture failed`, error);
	}
}

const tierProps = (plan: KnownPlan) =>
	plan === "loading" ? {} : { tier: plan };

export const trackKindlingOpened = (
	posthog: Capture,
	pathId: string,
	plan: KnownPlan
) => capture(posthog, "path_opened", { pathId, ...tierProps(plan) });

export const trackTwigStarted = (
	posthog: Capture,
	twig: { actionType: string; pathId: string },
	plan: KnownPlan
) =>
	capture(posthog, "step_started", {
		actionType: twig.actionType,
		pathId: twig.pathId,
		...tierProps(plan),
	});

/** Once per kindling: `use-plus-line.ts` remembers the last one it was seen on. */
export const trackPlusLineShown = (posthog: Capture, pathId: string) =>
	capture(posthog, "plus_upsell_shown", { pathId, surface: KINDLING_LINE });

export const trackPlusLineTapped = (posthog: Capture, pathId: string) =>
	capture(posthog, "plus_upsell_tapped", { pathId, surface: KINDLING_LINE });
