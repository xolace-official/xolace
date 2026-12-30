import {
	BADGE_PUSH,
	isChatNotificationType,
} from "@xolace/backend/convex/lib/chatNotifications";
import { PIECE_NOTICE_TYPES } from "@xolace/backend/shared";
import { setOpenChat } from "@/modules/chat-push";

type NotificationData = Record<string, unknown> | undefined | null;

interface PresentedNotification {
	request: { identifier: string; content: { data?: NotificationData } };
}

let activeConversationId: string | null = null;

export function setActiveNotificationConversation(conversationId: string) {
	activeConversationId = conversationId;
	setOpenChat(conversationId);
}

export function clearActiveNotificationConversation(conversationId: string) {
	if (activeConversationId === conversationId) {
		activeConversationId = null;
		setOpenChat(null);
	}
}

const PIECE_NOTICES: ReadonlySet<unknown> = new Set(PIECE_NOTICE_TYPES);

/** A piece's ready or failed push (#1005): in the app, its own banner says it instead. */
export const isPieceNotice = (data: NotificationData): boolean =>
	PIECE_NOTICES.has(data?.type);

/** A kit timer's end (#1235): set on this phone; in the app, the timer screen says it. */
export const KIT_TIMER_NOTICE = "kit_timer";

export function suppressedInForeground(data: NotificationData): boolean {
	if (
		isPieceNotice(data) ||
		data?.type === KIT_TIMER_NOTICE ||
		data?.type === BADGE_PUSH
	) {
		return true;
	}
	return (
		isChatNotificationType(data?.type) &&
		typeof data?.conversationId === "string" &&
		data.conversationId === activeConversationId
	);
}

const idsWhere = (
	presented: PresentedNotification[],
	goes: (data: NonNullable<NotificationData>) => boolean
): string[] =>
	presented
		.filter(({ request: { content } }) => {
			const { data } = content;
			return data && isChatNotificationType(data.type) && goes(data);
		})
		.map(({ request }) => request.identifier);

export const conversationNotificationIds = (
	presented: PresentedNotification[],
	conversationId: string
): string[] =>
	idsWhere(presented, (data) => data.conversationId === conversationId);

export const chatNotificationIds = (
	presented: PresentedNotification[]
): string[] => idsWhere(presented, () => true);

/**
 * Those of a message they have read by now, as on another phone. `readTo`: how far, by chat, as the
 * last answer has it. One that came after that answer is further on, and stays.
 */
export const readNotificationIds = (
	presented: PresentedNotification[],
	readTo: ReadonlyMap<string, number>
): string[] =>
	idsWhere(
		presented,
		({ conversationId, ordinal }) =>
			typeof conversationId === "string" &&
			typeof ordinal === "number" &&
			ordinal <= (readTo.get(conversationId) ?? 0)
	);
