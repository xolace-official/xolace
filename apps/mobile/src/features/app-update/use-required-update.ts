import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { getAppInfoFromTheStore } from "@/helpers/utils/version-check";
import { updateRequired } from "./required-update-model";

// The binary's own version, not the OTA bundle's config, which can be newer.
const INSTALLED =
	Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null;

/**
 * Whether this app is below its store's minimum supported version and must
 * update to continue (`required-update-model.ts`). It reads the store's live
 * version only once the app is below the minimum.
 */
export function useRequiredUpdate(): boolean {
	const minimums = useQuery(api.appVersion.minimum.get, {});
	const minimum =
		Platform.OS === "ios" || Platform.OS === "android"
			? minimums?.[Platform.OS]
			: null;
	const below = updateRequired({ installed: INSTALLED, minimum, store: null });
	const [store, setStore] = useState<string | null>(null);

	useEffect(() => {
		if (!below) {
			return;
		}
		let cancelled = false;
		getAppInfoFromTheStore()
			.then((info) => {
				if (!cancelled) {
					setStore(info?.version || null);
				}
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [below]);

	return updateRequired({ installed: INSTALLED, minimum, store });
}
