import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import type { PostHog } from "posthog-react-native";
import { COPY } from "./copy";
import type { NotSentReason } from "./thread/refusal";

/**
 * What the app tells PostHog about chat (`docs/plan/chat-v1.md` §8.9). Only the data hooks
 * call these. Never sent: what a message says, who it is with, or any id. Rules:
 * `.agents/rules/analytics.md`.
 */

type Kind = NonNullable<
	FunctionReturnType<typeof api.chat.reads.thread>
>["kind"];

interface ChatEvents {
	chat_message_not_sent: { reason: NotSentReason };
	chat_message_sent: {
		kind: Kind;
		/** It left the field while the phone was offline, and waited. */
		queued_offline: boolean;
	};
}
type ChatEvent = keyof ChatEvents;

const KINDS: readonly unknown[] = [
	"xolacer_chat",
	"announcements",
	"huddle",
] satisfies Kind[];

type Check = (value: unknown) => boolean;

/** Every key each event may carry, with the values it may take. */
const CHAT_EVENT_KEYS = {
	chat_message_not_sent: {
		reason: (value) =>
			typeof value === "string" && Object.hasOwn(COPY.notSent.reasons, value),
	},
	chat_message_sent: {
		kind: (value) => KINDS.includes(value),
		queued_offline: (value) => typeof value === "boolean",
	},
} as const satisfies {
	[E in ChatEvent]: { readonly [K in keyof ChatEvents[E]]: Check };
};

export function trackChat<E extends ChatEvent>(
	posthog: Pick<PostHog, "capture">,
	event: E,
	properties: ChatEvents[E]
) {
	const checks: Readonly<Record<string, Check>> = CHAT_EVENT_KEYS[event];
	const kept = Object.fromEntries(
		Object.entries(properties).filter(
			([key, value]) => Object.hasOwn(checks, key) && checks[key]?.(value)
		)
	);
	try {
		posthog.capture(event, kept);
	} catch (error) {
		console.error(`[chat] ${event} capture failed`, error);
	}
}
