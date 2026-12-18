import {
	dismissNotificationAsync,
	getPresentedNotificationsAsync,
} from "expo-notifications";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect } from "react";
import { AppState } from "react-native";
import {
	clearActiveNotificationConversation,
	conversationNotificationIds,
	setActiveNotificationConversation,
} from "@/lib/notification-suppression";

export function useDismissThreadNotifications(conversationId: string) {
	const isFocused = useIsFocused();

	// biome-ignore lint/plugin/no-unreasoned-effect: clears this thread's notifications from the tray and marks it the active conversation while focused.
	useEffect(() => {
		if (!isFocused) {
			return;
		}

		setActiveNotificationConversation(conversationId);

		const dismissPresented = () => {
			getPresentedNotificationsAsync()
				.then((presented) =>
					Promise.all(
						conversationNotificationIds(presented, conversationId).map((id) =>
							dismissNotificationAsync(id)
						)
					)
				)
				.catch((error) => {
					if (__DEV__) {
						console.log("[connect] failed to clear conversation tray", error);
					}
				});
		};

		dismissPresented();
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") {
				dismissPresented();
			}
		});

		return () => {
			subscription.remove();
			clearActiveNotificationConversation(conversationId);
		};
	}, [conversationId, isFocused]);
}
