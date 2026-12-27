import type { Id } from "../_generated/dataModel";
import type { ConversationOrigin } from "../lib/xolacerSuggestion";
import { posthog } from "../posthog";

/** The server events of requests to a Xolacer. Never who asked, who was asked, or any id. */
interface RequestEvents {
	xolacer_request_accepted: { latencyMs: number; recipientPresent: boolean };
	xolacer_request_sent: { origin: ConversationOrigin };
}
type RequestEvent = keyof RequestEvents;

const REQUEST_EVENT_KEYS = {
	xolacer_request_accepted: ["latencyMs", "recipientPresent"],
	xolacer_request_sent: ["origin"],
} as const satisfies {
	[E in RequestEvent]: readonly (keyof RequestEvents[E])[];
};

/** Drops unknown keys; a failed capture never fails the write. */
export async function captureRequest<E extends RequestEvent>(
	ctx: Parameters<typeof posthog.capture>[0],
	event: E,
	distinctId: Id<"emotional_profiles">,
	properties: RequestEvents[E]
): Promise<void> {
	try {
		const allowed: readonly string[] = REQUEST_EVENT_KEYS[event];
		await posthog.capture(ctx, {
			distinctId,
			event,
			properties: Object.fromEntries(
				Object.entries(properties).filter(([key]) => allowed.includes(key))
			),
		});
	} catch (error) {
		console.error(`[xolacers] ${event} capture failed`, error);
	}
}
