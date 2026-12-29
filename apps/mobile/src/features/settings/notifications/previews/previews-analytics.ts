import type { PostHog } from "posthog-react-native";
import {
	CHAT_PREVIEWS,
	type ChatPreviews,
} from "@/features/settings/notifications/copy";

/**
 * What the app tells PostHog about Message previews (`docs/plan/chat-v1.md` §8.9): the choice, and
 * nothing of any chat. Rules: `.agents/rules/analytics.md`.
 */
interface PreviewEvents {
	chat_preview_setting_changed: { value: ChatPreviews };
}

type PreviewEvent = keyof PreviewEvents;

const isChoice = (value: unknown) =>
	CHAT_PREVIEWS.some(({ id }) => id === value);

/** Every key each event may carry, with the values it may take. */
const PREVIEW_EVENT_KEYS = {
	chat_preview_setting_changed: { value: isChoice },
} as const satisfies {
	[E in PreviewEvent]: Record<
		keyof PreviewEvents[E],
		(value: unknown) => boolean
	>;
};

export function trackChatPreviews(
	posthog: Pick<PostHog, "capture">,
	properties: PreviewEvents["chat_preview_setting_changed"]
) {
	const event = "chat_preview_setting_changed";
	const allowed: Record<string, (value: unknown) => boolean> =
		PREVIEW_EVENT_KEYS[event];
	try {
		posthog.capture(
			event,
			Object.fromEntries(
				Object.entries(properties).filter(([key, value]) =>
					allowed[key]?.(value)
				)
			)
		);
	} catch (error) {
		console.error(`[chat] ${event} capture failed`, error);
	}
}
