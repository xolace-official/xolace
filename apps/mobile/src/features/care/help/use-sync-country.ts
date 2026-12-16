import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import * as Localization from "expo-localization";
import { useEffect } from "react";

/**
 * Sends the device's region to the backend as the person's country, so the
 * crisis and support cards Xolace sends (the mirror, Talk, Xolacer chat …)
 * name that country's helplines (`preferences/country.ts`). Runs from the root
 * layout once the account's preferences row has loaded (nothing to save it on
 * before) and only when the region differs from what's stored. Any region
 * is sent, not only the ones with resources today; offline, Convex holds it
 * until it reconnects.
 */
export function useSyncCountry(
	preferences: { country?: string } | null | undefined
) {
	const setCountry = useMutation(api.preferences.country.setCountry);
	const loaded = preferences != null;
	const stored = preferences?.country;
	useEffect(() => {
		if (!loaded) {
			return;
		}
		const region = Localization.getLocales()[0]?.regionCode;
		if (!region || region.toUpperCase() === stored) {
			return;
		}
		setCountry({ regionCode: region }).catch((err) => {
			console.warn("[country] couldn't save the device region", err);
		});
	}, [loaded, stored, setCountry]);
}
