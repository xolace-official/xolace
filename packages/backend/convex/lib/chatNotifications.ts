/**
 * Notification types, as they travel in the push `data` payload. Prefixed so
 * the client's tap handler can tell them apart from the AI-nudge types, which
 * share that field.
 */
export type ChatNotificationType =
	| "chat_request"
	| "chat_accepted"
	| "chat_declined"
	| "chat_expired"
	| "chat_message"
	| "xolace_message";

/** Only a number for the icon, to builds with Chat v1 in them. The open app counts it itself. */
export const BADGE_PUSH = "badge";

/** What a build with Chat v1 in it is sent (`chat/push.ts`). No other gets the last two. */
export type ChatPushType =
	| Exclude<ChatNotificationType, "xolace_message">
	| "chat_announcement"
	| "chat_picked_back_up";

const TYPES: (ChatNotificationType | ChatPushType)[] = [
	"chat_request",
	"chat_accepted",
	"chat_declined",
	"chat_expired",
	"chat_message",
	"xolace_message",
	"chat_announcement",
	"chat_picked_back_up",
];

export function isChatNotificationType(
	value: unknown
): value is ChatNotificationType | ChatPushType {
	return TYPES.includes(value as ChatNotificationType);
}

export interface ChatNotificationContent {
	body: string;
	title: string;
}

export const CHAT_REQUEST_SUBTITLE =
	"Wants to talk, accept when you have space";

/**
 * Where tapping lands.
 *
 * `tappedAt` is what makes a repeat arrival land: identical params look like
 * no navigation at all to a screen that is already mounted.
 */
export function chatNotificationRoute(
	type: ChatNotificationType | ChatPushType,
	conversationId: string,
	tappedAt: number
) {
	switch (type) {
		case "chat_request":
			return {
				params: { t: String(tappedAt), view: "chats" },
				pathname: "/connect",
			} as const;
		case "chat_accepted":
		case "chat_announcement":
		case "chat_message":
		case "chat_picked_back_up":
			return {
				params: { conversationId },
				pathname: "/chat/[conversationId]",
			} as const;
		case "chat_declined":
		case "chat_expired":
			return {
				params: { t: String(tappedAt), view: "xolacers" },
				pathname: "/connect",
			} as const;
		case "xolace_message":
			return { params: {}, pathname: "/xolace-channel" } as const;
		default:
			return type satisfies never;
	}
}

/**
 * Title and body for one event.
 *
 * The pseudonym goes in the **title**, not the body, so that two requests at once
 * can be told apart on a lock screen. Nothing anyone wrote ever reaches either
 * field.
 */
export function chatNotificationContent(
	type: ChatNotificationType,
	counterpartName = "Xolace"
): ChatNotificationContent {
	switch (type) {
		case "chat_request":
			return { body: CHAT_REQUEST_SUBTITLE, title: counterpartName };
		case "chat_accepted":
			return {
				body: "Has space for you, your conversation is open",
				title: counterpartName,
			};
		case "chat_declined":
			return {
				body: "That conversation didn't open. Other xolacers are available.",
				title: "Xolace",
			};
		case "chat_expired":
			return {
				body: "That request timed out without an answer. Other xolacers are here.",
				title: "Xolace",
			};
		case "chat_message":
			return { body: "Sent you a message", title: counterpartName };
		case "xolace_message":
			return { body: "Posted a new message", title: "Xolace" };
		default:
			return type satisfies never;
	}
}

const CHANNEL_ID_PREFIX = "xolacer_";

export function xolacerChannelId(conversationId: string): string {
	return `${CHANNEL_ID_PREFIX}${conversationId}`;
}

/**
 * Returns the raw id string only — the caller still has to check it names a
 * real row, because a forged payload can put any text after the prefix.
 */
export function conversationIdFromChannelId(channelId: unknown): string | null {
	if (typeof channelId !== "string") {
		return null;
	}
	if (!channelId.startsWith(CHANNEL_ID_PREFIX)) {
		return null;
	}
	const id = channelId.slice(CHANNEL_ID_PREFIX.length);
	return id.length > 0 ? id : null;
}

/**
 * Who gets told about a message, derived from **our** conversation row rather
 * than from the webhook's member list.
 */
export function messageNotificationRecipient<T extends string>(
	conversation: { userProfileId: T; xolacerProfileId: T },
	senderId: unknown
): T | null {
	if (senderId === conversation.userProfileId) {
		return conversation.xolacerProfileId;
	}
	if (senderId === conversation.xolacerProfileId) {
		return conversation.userProfileId;
	}
	return null;
}

export const MESSAGE_NOTIFICATION_WINDOW_MS = 2 * 60 * 1000;

export function messageNotificationSuppressed(
	lastNotifiedAt: number | undefined,
	now: number
): boolean {
	if (lastNotifiedAt === undefined) {
		return false;
	}
	return now - lastNotifiedAt < MESSAGE_NOTIFICATION_WINDOW_MS;
}

/**
 * Which of a conversation's two stamps belongs to the person being notified.
 */
export function messageNotifiedField<T extends string>(
	conversation: { userProfileId: T },
	recipientProfileId: T
): "lastNotifiedUserAt" | "lastNotifiedXolacerAt" {
	return recipientProfileId === conversation.userProfileId
		? "lastNotifiedUserAt"
		: "lastNotifiedXolacerAt";
}

/**
 * May we send this person a conversation notification?
 *
 * `chat` is absent on every row written before it existed, and absent means
 * enabled. A missing preferences row is nobody who ever turned notifications on.
 */
export function chatNotificationsAllowed(
	notifications: { enabled: boolean; chat?: boolean } | null | undefined
): boolean {
	if (!notifications) {
		return false;
	}
	return notifications.enabled && notifications.chat !== false;
}
