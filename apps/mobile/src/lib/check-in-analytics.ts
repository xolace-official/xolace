import type { PostHog } from "posthog-react-native";

/**
 * What the app tells PostHog about the check-in's next step (#1108): the
 * user's own tool opened from it, I'll do it on the tool's sheet, and Talk
 * it through; and What helped? after a good answer (#1109): one of their
 * tools picked, or their own words sent. Taps, so the app sends them; the
 * server sends none.
 *
 * Never sent: the tool's name, steps or words, what they typed, the
 * check-in's question, or any id. Only decided enums and booleans: the tier, whether it came from
 * an escalation, what it asked about, how the answer reads, and whether the
 * tool is the one it asked about. Each event's keys are allowlisted below
 * and anything else is dropped; a failed capture never fails a tap. Rules
 * for every feature: `.agents/rules/analytics.md`.
 */

type AnchorKind = "mirror" | "tool" | "told_item" | "event";
type Response = "still_here" | "heavier";
type GoodResponse = "lighter" | "processed";
type Tier = "acute" | "elevated" | "standard";

interface CheckInEvents {
	check_in_talk_opened: {
		anchor_kind: AnchorKind;
		escalation_derived: boolean;
		response: Response;
		tier: Tier;
	};
	check_in_tool_opened: {
		anchor_kind: AnchorKind;
		asked_about: boolean;
		escalation_derived: boolean;
		response: Response;
		tier: Tier;
	};
	check_in_tool_started: { asked_about: boolean };
	check_in_what_helped: {
		anchor_kind: AnchorKind;
		/** One of their tools tapped, or their own words sent (never the words). */
		choice: "picked" | "typed";
		escalation_derived: boolean;
		response: GoodResponse;
		tier: Tier;
	};
}
type CheckInEvent = keyof CheckInEvents;

/**
 * Every key each event may carry. The `satisfies` keeps it in step with the
 * types above: a key added there and not here fails to compile.
 */
const CHECK_IN_EVENT_KEYS = {
	check_in_talk_opened: [
		"anchor_kind",
		"escalation_derived",
		"response",
		"tier",
	],
	check_in_tool_opened: [
		"anchor_kind",
		"asked_about",
		"escalation_derived",
		"response",
		"tier",
	],
	check_in_tool_started: ["asked_about"],
	check_in_what_helped: [
		"anchor_kind",
		"choice",
		"escalation_derived",
		"response",
		"tier",
	],
} as const satisfies {
	[E in CheckInEvent]: readonly (keyof CheckInEvents[E])[];
};

type Capture = Pick<PostHog, "capture">;

function allowlisted<E extends CheckInEvent>(
	event: E,
	properties: CheckInEvents[E]
): Record<string, string | number | boolean> {
	const allowed: readonly string[] = CHECK_IN_EVENT_KEYS[event];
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

function capture<E extends CheckInEvent>(
	posthog: Capture,
	event: E,
	properties: CheckInEvents[E]
) {
	try {
		posthog.capture(event, allowlisted(event, properties));
	} catch (error) {
		console.error(`[check-in] ${event} capture failed`, error);
	}
}

export const trackToolOpened = (
	posthog: Capture,
	properties: CheckInEvents["check_in_tool_opened"]
) => capture(posthog, "check_in_tool_opened", properties);

export const trackToolStarted = (posthog: Capture, askedAbout: boolean) =>
	capture(posthog, "check_in_tool_started", { asked_about: askedAbout });

export const trackTalkOpened = (
	posthog: Capture,
	properties: CheckInEvents["check_in_talk_opened"]
) => capture(posthog, "check_in_talk_opened", properties);

export const trackWhatHelped = (
	posthog: Capture,
	properties: CheckInEvents["check_in_what_helped"]
) => capture(posthog, "check_in_what_helped", properties);
