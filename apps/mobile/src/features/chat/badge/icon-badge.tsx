import { setBadgeCountAsync } from "expo-notifications";
import { useEffect } from "react";
import { useChatBadge } from "./use-chat-badge";

export function IconBadge() {
	const count = useChatBadge();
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
	console.warn("[chat] icon badge update failed", error);
