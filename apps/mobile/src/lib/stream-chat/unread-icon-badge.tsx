import { setBadgeCountAsync } from "expo-notifications";
import { useEffect } from "react";
import { useUnreadBadge } from "@/lib/stream-chat/use-unread-badge";

export function UnreadIconBadge() {
	const count = useUnreadBadge();
	// biome-ignore lint/plugin/no-unreasoned-effect: sets the app icon's badge count (expo-notifications).
	useEffect(() => {
		if (count === null) {
			return;
		}
		setBadgeCountAsync(count).catch(warn);
	}, [count]);
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the app icon's badge on unmount.
	useEffect(
		() => () => {
			setBadgeCountAsync(0).catch(warn);
		},
		[]
	);
	return null;
}

const warn = (error: unknown) =>
	console.warn("[xolacer-chat] icon badge update failed", error);
