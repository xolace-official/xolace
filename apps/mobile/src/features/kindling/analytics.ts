import type { PostHog } from "posthog-react-native";
import type { PlusStatus } from "@/features/purchases/plus-status";

/**
 * What the app tells PostHog about a kindling: it opened, and a twig was
 * started. What the server decides (made, notified, tended, closed) it sends
 * itself, from `convex/paths/analytics.ts`; no event is sent from both sides.
 * Events: `docs/analytics/kindling.md`; rules: `.agents/rules/analytics.md`.
 *
 * `tier` is the user's plan as the event is sent. While it is still loading the
 * event goes without it, neither held back nor called free.
 */

type Tier = Exclude<PlusStatus, "loading">;

interface KindlingClientEvents {
	path_opened: { pathId: string; tier?: Tier };
	step_started: { actionType: string; pathId: string; tier?: Tier };
}
type KindlingClientEvent = keyof KindlingClientEvents;

/** Every key each event may carry; one added to a type and not here fails to compile. */
const KINDLING_CLIENT_EVENT_KEYS: {
	[E in KindlingClientEvent]: Record<keyof KindlingClientEvents[E], true>;
} = {
	path_opened: { pathId: true, tier: true },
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

const tierProps = (plan: PlusStatus) =>
	plan === "loading" ? {} : { tier: plan };

export const trackKindlingOpened = (
	posthog: Capture,
	pathId: string,
	plan: PlusStatus
) => capture(posthog, "path_opened", { pathId, ...tierProps(plan) });

export const trackTwigStarted = (
	posthog: Capture,
	twig: { actionType: string; pathId: string },
	plan: PlusStatus
) =>
	capture(posthog, "step_started", {
		actionType: twig.actionType,
		pathId: twig.pathId,
		...tierProps(plan),
	});
