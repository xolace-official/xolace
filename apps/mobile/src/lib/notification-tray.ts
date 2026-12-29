import {
	dismissNotificationAsync,
	getPresentedNotificationsAsync,
} from "expo-notifications";
import { useEffect } from "react";
import { AppState } from "react-native";
import {
	chatNotificationIds,
	clearActiveNotificationConversation,
	conversationNotificationIds,
	setActiveNotificationConversation,
} from "@/lib/notification-suppression";

type Presented = Awaited<ReturnType<typeof getPresentedNotificationsAsync>>;

/** Takes the notifications `which` picks off the phone's lock screen and tray. */
export async function clearFromTray(
	which: (presented: Presented) => string[]
): Promise<void> {
	try {
		const ids = which(await getPresentedNotificationsAsync());
		await Promise.all(ids.map((id) => dismissNotificationAsync(id)));
	} catch (error) {
		if (__DEV__) {
			console.log("[notifications] failed to clear the tray", error);
		}
	}
}

/** Every chat one, as whose chats these are changes: they name people. */
export const clearChatFromTray = () => clearFromTray(chatNotificationIds);

/**
 * While they have this chat in front of them its notifications go from the tray, and a new one
 * shows no banner.
 */
export function useConversationTray(
	conversationId: string | undefined,
	inFront: boolean
) {
	// biome-ignore lint/plugin/no-unreasoned-effect: clears this chat's notifications from the tray, and marks it the one that is open.
	useEffect(() => {
		if (!(inFront && conversationId)) {
			return;
		}
		setActiveNotificationConversation(conversationId);
		const clear = () =>
			clearFromTray((presented) =>
				conversationNotificationIds(presented, conversationId)
			);
		clear();
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") {
				clear();
			}
		});
		return () => {
			subscription.remove();
			clearActiveNotificationConversation(conversationId);
		};
	}, [conversationId, inFront]);
}
