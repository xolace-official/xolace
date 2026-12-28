import type { Id } from "../_generated/dataModel";
import type { ChatReportReason } from "../lib/shared";
import type { ConversationOrigin } from "../lib/xolacerSuggestion";
import { posthog } from "../posthog";

/** The server events of Xolacer chats. Never who the other person is, or any id. */
interface XolacerChatEvents {
	/** Either of the two blocked the other, once a block. */
	chat_blocked: Record<never, never>;
	/** One of the two reported the other. Never sent for a worry about their safety. */
	chat_report_submitted: {
		also_block: boolean;
		reason: Exclude<ChatReportReason, "safety_concern">;
	};
	xolacer_request_accepted: { latencyMs: number; recipientPresent: boolean };
	xolacer_request_sent: { origin: ConversationOrigin };
}
type XolacerChatEvent = keyof XolacerChatEvents;

const XOLACER_CHAT_EVENT_KEYS = {
	chat_blocked: [],
	chat_report_submitted: ["also_block", "reason"],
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
