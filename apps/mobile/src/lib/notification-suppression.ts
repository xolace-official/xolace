import { isChatNotificationType } from "@xolace/backend/convex/lib/chatNotifications";
import { PIECE_NOTICE_TYPES } from "@xolace/backend/shared";

type NotificationData = Record<string, unknown> | undefined | null;

interface PresentedNotification {
	request: { identifier: string; content: { data?: NotificationData } };
}

let activeConversationId: string | null = null;

export function setActiveNotificationConversation(conversationId: string) {
	activeConversationId = conversationId;
}

export function clearActiveNotificationConversation(conversationId: string) {
	if (activeConversationId === conversationId) {
		activeConversationId = null;
	}
}

const PIECE_NOTICES: ReadonlySet<unknown> = new Set(PIECE_NOTICE_TYPES);

/** A piece's ready or failed push (#1005): in the app, its own banner says it instead. */
export const isPieceNotice = (data: NotificationData): boolean =>
	PIECE_NOTICES.has(data?.type);

/** A kit timer's end (#1235): set on this phone; in the app, the timer screen says it. */
export const KIT_TIMER_NOTICE = "kit_timer";

export function suppressedInForeground(data: NotificationData): boolean {
	if (isPieceNotice(data) || data?.type === KIT_TIMER_NOTICE) {
		return true;
	}
	return (
		isChatNotificationType(data?.type) &&
		typeof data?.conversationId === "string" &&
		data.conversationId === activeConversationId
	);
}

export function conversationNotificationIds(
	presented: PresentedNotification[],
	conversationId: string
): string[] {
	return presented
		.filter((n) => {
			const { data } = n.request.content;
			return (
				isChatNotificationType(data?.type) &&
				data?.conversationId === conversationId
			);
		})
		.map((n) => n.request.identifier);
}
