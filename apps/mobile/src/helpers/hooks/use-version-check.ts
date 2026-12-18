import Constants from "expo-constants";
import { useEffect } from "react";
import {
	getAppInfoFromTheStore,
	shouldUpdateApp,
} from "../utils/version-check";

interface UseVersionCheckOptions {
	onVersionChecked: (isNewVersionAvailable: boolean) => void;
}

export function useVersionCheck({ onVersionChecked }: UseVersionCheckOptions) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: one store check per launch; callers pass a fresh onVersionChecked each render.
	// biome-ignore lint/plugin/no-unreasoned-effect: one store version lookup per launch.
	useEffect(() => {
		if (__DEV__) {
			return;
		}

		let cancelled = false;

		const checkForUpdate = async () => {
			try {
				const result = await getAppInfoFromTheStore();
				const newestVersion = result?.version;
				const installedVersion = Constants.expoConfig?.version;

				if (cancelled) {
					return;
				}

				if (
					installedVersion &&
					newestVersion &&
					shouldUpdateApp(installedVersion, newestVersion)
				) {
					onVersionChecked(true);
				} else {
					onVersionChecked(false);
				}
			} catch (error) {
				console.log("[useVersionCheck] Failed to check for updates:", error);
				if (!cancelled) {
					onVersionChecked(false);
				}
			}
		};

		checkForUpdate();
		return () => {
			cancelled = true;
		};
	}, []);
}
