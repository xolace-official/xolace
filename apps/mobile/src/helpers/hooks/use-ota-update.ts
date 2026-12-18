import {
	checkForUpdateAsync,
	fetchUpdateAsync,
	useUpdates,
} from "expo-updates";
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";

const INACTIVE_OR_BACKGROUND = /inactive|background/;

interface UseOtaUpdateOptions {
	isNewVersionAvailable: boolean;
	isVersionChecked: boolean;
	onUpdateReady: () => void;
}

export function useOtaUpdate({
	isVersionChecked,
	isNewVersionAvailable,
	onUpdateReady,
}: UseOtaUpdateOptions) {
	const { isUpdateAvailable } = useUpdates();
	const appState = useRef(AppState.currentState);
	// isUpdateAvailable stays true once an update is downloaded, and nothing relaunches
	// the app to clear it, so without this the sheet reopens on every foreground.
	const hasNotified = useRef<boolean>(false);

	// biome-ignore lint/plugin/no-manual-memo: in the update effects' deps.
	const handleUpdate = useCallback(async () => {
		if (!(isUpdateAvailable && isVersionChecked) || isNewVersionAvailable) {
			return;
		}
		if (hasNotified.current) {
			return;
		}

		try {
			await fetchUpdateAsync();
			hasNotified.current = true;
			onUpdateReady();
		} catch (error) {
			console.log("[useOtaUpdate] Failed to fetch update:", error);
		}
	}, [
		isUpdateAvailable,
		isVersionChecked,
		isNewVersionAvailable,
		onUpdateReady,
	]);

	// biome-ignore lint/plugin/no-unreasoned-effect: downloads the OTA update expo-updates reports, once the store-version check is done.
	useEffect(() => {
		if (__DEV__) {
			return;
		}
		handleUpdate();
	}, [handleUpdate]);

	// biome-ignore lint/plugin/no-unreasoned-effect: rechecks for an OTA update when AppState brings the app back.
	useEffect(() => {
		if (__DEV__) {
			return;
		}

		const subscription = AppState.addEventListener("change", (nextAppState) => {
			if (
				appState.current?.match(INACTIVE_OR_BACKGROUND) &&
				nextAppState === "active"
			) {
				checkForUpdateAsync()
					.then(() => handleUpdate())
					.catch((error) => {
						console.log(
							"[useOtaUpdate] Failed to check for update on foreground:",
							error
						);
					});
			}
			appState.current = nextAppState;
		});

		return () => subscription.remove();
	}, [handleUpdate]);
}
