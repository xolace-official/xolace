import { nativeBuildVersion } from "expo-application";
import Constants from "expo-constants";
import { usePathname } from "expo-router";
import { channel, updateId } from "expo-updates";
import { useAppTheme } from "@/context/app-theme-context";

// expo-updates gives a dev client an empty channel, not null.
const known = (value: string | null) => (value ? value : undefined);

/**
 * Where and on what an item was sent from. Build, update and channel
 * (#1067) are left out when the build has none (a dev client has no update
 * or channel), which the team reads as "—".
 */
export function useFeedbackContext(route?: string) {
	const pathname = usePathname();
	const { currentTheme } = useAppTheme();
	return {
		appVersion: Constants.expoConfig?.version ?? "",
		buildNumber: known(nativeBuildVersion),
		channel: known(channel),
		platform: process.env.EXPO_OS ?? "",
		route: route ?? pathname,
		themeName: currentTheme,
		updateId: known(updateId),
	};
}
