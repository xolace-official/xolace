import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import * as Localization from "expo-localization";
import { useEffect, useRef } from "react";

import { regionToReport } from "@/features/care/help/country-report";

/**
 * Sends the device's region to the backend as the person's country, so the
 * crisis and support cards Xolace sends (the mirror, Talk, Xolacer chat …)
 * name that country's helplines (`preferences/country.ts`). Runs from the root
 * layout once the account's preferences row has loaded (nothing to save it on
 * before) and only when the region differs from what's stored. Each account
 * and region is reported once per launch (`regionToReport`); a failed report
 * is tried again on the next preferences change. Any region is sent, not only
 * the ones with resources today; offline, Convex holds it until it reconnects.
 */
export function useSyncCountry(
	preferences: { country?: string } | null | undefined,
	accountId: string | null | undefined
) {
	const setCountry = useMutation(api.preferences.country.setCountry);
	const reported = useRef<string | null>(null);
	const loaded = preferences != null;
	const stored = preferences?.country;
	useEffect(() => {
		if (!loaded) {
			return;
		}
		const region = regionToReport({
			accountId,
			region: Localization.getLocales()[0]?.regionCode,
			reported: reported.current,
			stored,
		});
		if (!region) {
			return;
		}
		const key = `${accountId}:${region}`;
		// Marked before the write lands, so a stored change meanwhile doesn't send it twice.
		reported.current = key;
		setCountry({ regionCode: region }).catch((err) => {
			if (reported.current === key) {
				reported.current = null;
			}
			console.warn("[country] couldn't save the device region", err);
		});
	}, [loaded, stored, accountId, setCountry]);
}
