import type { Id } from "../_generated/dataModel";
import type { ConversationOrigin } from "../lib/xolacerSuggestion";
import { posthog } from "../posthog";

/** The server events of Xolacer chats. Never who the other person is, or any id. */
interface XolacerChatEvents {
	/** Either of the two blocked the other, once a block. */
	chat_blocked: Record<never, never>;
	xolacer_request_accepted: { latencyMs: number; recipientPresent: boolean };
	xolacer_request_sent: { origin: ConversationOrigin };
}
type XolacerChatEvent = keyof XolacerChatEvents;

const XOLACER_CHAT_EVENT_KEYS = {
	chat_blocked: [],
	xolacer_request_accepted: ["latencyMs", "recipientPresent"],
	xolacer_request_sent: ["origin"],
} as const satisfies {
	[E in XolacerChatEvent]: readonly (keyof XolacerChatEvents[E])[];
};

/** Drops unknown keys; a failed capture never fails the write. */
export async function captureXolacerChat<E extends XolacerChatEvent>(
	ctx: Parameters<typeof posthog.capture>[0],
	event: E,
	distinctId: Id<"emotional_profiles">,
	properties: XolacerChatEvents[E]
): Promise<void> {
	try {
		const allowed: readonly string[] = XOLACER_CHAT_EVENT_KEYS[event];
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
