import type { PostHog } from "posthog-react-native";

/**
 * What the app tells PostHog about product feedback (#1067): the feedback
 * sheet opening, an item sent, "What's new" and Help opened. A concern is
 * counted here as `product_feedback_submitted` (kind `concern`) and by the
 * server as `concern_report_submitted`: two events, each from one side.
 *
 * Never sent: what anyone wrote, the subject of a concern, or an id or code
 * in a route. `route` and `from` are the screen's path with every segment
 * that isn't a plain route word swapped for `[id]` (`/chat/[id]`,
 * `/gift/[id]`), so a report never names a person or carries a gift code.
 * Each event's keys are allowlisted below and anything else is dropped; a
 * failed capture never fails a send or a tap. Rules for every feature:
 * `.agents/rules/analytics.md`.
 */

type FeedbackKind = "bug" | "idea" | "concern";

interface FeedbackClientEvents {
	feedback_help_opened: { from: string };
	feedback_tray_opened: { route: string; source: "shake" | "dev_menu" };
	product_feedback_submitted: { from?: string; kind: FeedbackKind };
	whats_new_opened: Record<string, never>;
}
type FeedbackClientEvent = keyof FeedbackClientEvents;

/**
 * Every key each event may carry. The `satisfies` keeps it in step with the
 * types above: a key added there and not here fails to compile.
 */
const FEEDBACK_CLIENT_EVENT_KEYS = {
	feedback_help_opened: ["from"],
	feedback_tray_opened: ["route", "source"],
	product_feedback_submitted: ["from", "kind"],
	whats_new_opened: [],
} as const satisfies {
	[E in FeedbackClientEvent]: readonly (keyof FeedbackClientEvents[E])[];
};

type Capture = Pick<PostHog, "capture">;

// Route names are short lowercase words, hyphenated (`check-in`). Anything
// else is a value: a Convex id (32 letters and digits), a gift code
// (`K7QX-29PM`), a number. Unknown shapes are dropped, not let through.
const ROUTE_WORD = /^[a-z]{1,24}(?:-[a-z]{1,24})*$/;

/** A path with its values swapped for `[id]`: `/xolacer/k57…` → `/xolacer/[id]`. */
export const routeOf = (path: string): string =>
	path
		.split("/")
		.map((segment) =>
			segment === "" || ROUTE_WORD.test(segment) ? segment : "[id]"
		)
		.join("/");

function allowlisted<E extends FeedbackClientEvent>(
	event: E,
	properties: FeedbackClientEvents[E]
): Record<string, string | number | boolean> {
	const allowed: readonly string[] = FEEDBACK_CLIENT_EVENT_KEYS[event];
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

function capture<E extends FeedbackClientEvent>(
	posthog: Capture,
	event: E,
	properties: FeedbackClientEvents[E]
) {
	try {
		posthog.capture(event, allowlisted(event, properties));
	} catch (error) {
		console.error(`[feedback] ${event} capture failed`, error);
	}
}

export const trackTrayOpened = (
	posthog: Capture,
	route: string,
	source: FeedbackClientEvents["feedback_tray_opened"]["source"]
) =>
	capture(posthog, "feedback_tray_opened", { route: routeOf(route), source });

export const trackFeedbackSubmitted = (
	posthog: Capture,
	kind: FeedbackKind,
	from: string | undefined
) =>
	capture(posthog, "product_feedback_submitted", {
		kind,
		...(from !== undefined && { from: routeOf(from) }),
	});

export const trackWhatsNewOpened = (posthog: Capture) =>
	capture(posthog, "whats_new_opened", {});

export const trackHelpOpened = (posthog: Capture, from: string) =>
	capture(posthog, "feedback_help_opened", { from: routeOf(from) });
