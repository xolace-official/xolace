import { api } from "@xolace/backend/api";
import { useQueries } from "convex/react";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { getAppInfoFromTheStore } from "@/helpers/utils/version-check";
import {
	REQUIRED_UPDATE_HELP_PATH,
	updateRequired,
} from "./required-update-model";

// The binary's own version, not the OTA bundle's config, which can be newer.
const INSTALLED =
	Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null;

// useQueries hands back a failed read as an Error instead of throwing it: a
// backend without `appVersion/minimum` (rolled back) must not crash launch.
const MINIMUM_QUERY = {
	minimums: { args: {}, query: api.appVersion.minimum.get },
};

/** This platform's minimum: undefined while loading or unreadable. */
function useMinimum(): string | null | undefined {
	const result: unknown = useQueries(MINIMUM_QUERY).minimums;
	if (result === undefined || result instanceof Error) {
		return;
	}
	const minimums = result as { ios: string | null; android: string | null };
	return Platform.OS === "ios" || Platform.OS === "android"
		? minimums[Platform.OS]
		: null;
}

/**
 * Whether this app is below its store's minimum supported version and must
 * update to continue (`required-update-model.ts`). It reads the store's live
 * version only once the app is below the minimum, and again for each new
 * minimum: an answer for an older minimum counts as unknown.
 */
export function useRequiredUpdate(): boolean {
	const minimum = useMinimum();
	const below = updateRequired({ installed: INSTALLED, minimum, store: null });
	const [lookup, setLookup] = useState<{
		minimum: string;
		store: string | null;
	} | null>(null);

	useEffect(() => {
		if (!(below && minimum)) {
			return;
		}
		let cancelled = false;
		getAppInfoFromTheStore()
			.then((info) => {
				if (!cancelled) {
					setLookup({ minimum, store: info?.version || null });
				}
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [below, minimum]);

	const store =
		lookup !== null && lookup.minimum === minimum ? lookup.store : null;
	return updateRequired({ installed: INSTALLED, minimum, store });
}

/** Crisis lines opened from "Update to continue" are on screen. */
export const useOnUpdateHelp = (): boolean =>
	usePathname() === REQUIRED_UPDATE_HELP_PATH;
