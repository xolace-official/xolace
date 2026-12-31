import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { getPushPermissionState } from "@/lib/push-token";

/** Whether this phone lets Xolace notify them, read again on the way back from settings. Undefined until known. */
export function usePushAllowed(): boolean | undefined {
	const [allowed, setAllowed] = useState<boolean>();
	const focused = useIsFocused();
	// biome-ignore lint/plugin/no-unreasoned-effect: reads the push permission (expo-notifications) on focus and as the app comes back (AppState).
	useEffect(() => {
		if (!focused) {
			return;
		}
		let mounted = true;
		const settle = (next: boolean) => {
			if (mounted) {
				setAllowed(next);
			}
		};
		const read = () => {
			getPushPermissionState()
				.then((state) => settle(state === "granted"))
				.catch(() => settle(false));
		};
		read();
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				read();
			}
		});
		return () => {
			mounted = false;
			sub.remove();
		};
	}, [focused]);
	return allowed;
}
