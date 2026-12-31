import type { Doc } from "@xolace/backend/dataModel";
import type { PostHog } from "posthog-react-native";
import type { Opening } from "./reflect-model";

type Capture = Pick<PostHog, "capture">;

// biome-ignore lint/style/useConsistentTypeDefinitions: PostHog event properties need an index signature, which an interface lacks.
type OpeningAnswered = { source: Opening["source"] };

/** What the event may carry. Never the question, or which one it was: that can say what they told onboarding. */
const OPENING_ANSWERED_KEYS = [
	"source",
] as const satisfies readonly (keyof OpeningAnswered)[];

/**
 * A reflection's mirror arrived, and what kind of opening it began from. A session
 * read as a crisis, or not known not to be one, sends nothing.
 */
export function trackOpeningAnswered(
	posthog: Capture,
	{
		escalationTriggered,
		opening,
		safeguardLevel,
	}: Pick<Doc<"sessions">, "escalationTriggered" | "opening" | "safeguardLevel">
) {
	const crisis =
		escalationTriggered || !safeguardLevel || safeguardLevel === "crisis";
	if (crisis || !opening) {
		return;
	}
	const properties: Partial<OpeningAnswered> = {};
	for (const key of OPENING_ANSWERED_KEYS) {
		properties[key] = opening[key];
	}
	try {
		posthog.capture("opening_answered", properties);
	} catch (error) {
		console.error("[reflect] opening_answered capture failed", error);
	}
}

/**
 * Someone's words were on "You're not alone", or were tapped there. Nothing else: not whose,
 * which or what. The server shows none in a crisis, so neither is sent in one.
 */
export function trackPeerLine(
	posthog: Capture,
	event: "peer_line_shown" | "peer_line_opened"
) {
	try {
		posthog.capture(event);
	} catch (error) {
		console.error(`[reflect] ${event} capture failed`, error);
	}
}
