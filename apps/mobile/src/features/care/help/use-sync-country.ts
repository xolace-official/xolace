import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useLocales } from "expo-localization";
import { useEffect, useRef, useState } from "react";

import {
	countryRetryIn,
	regionToReport,
} from "@/features/care/help/country-report";

/**
 * Sends the device's region to the backend as the person's country, so the
 * crisis and support cards Xolace sends (the mirror, Talk, Xolacer chat …)
 * name that country's helplines (`preferences/country.ts`). Runs from the root
 * layout once the account's preferences row has loaded (nothing to save it on
 * before) and only when the region differs from what's stored. Each account
 * and region is reported once per launch (`regionToReport`), so two devices
 * don't answer each other's writes. `useLocales` re-renders when the phone's
 * region changes, which reports the new one. A failed report is tried again
 * after `countryRetryIn`. Any region is sent, not only the ones with resources
 * today; offline, Convex holds it until it reconnects.
 */
export function useSyncCountry(
	preferences: { country?: string } | null | undefined,
	accountId: string | null | undefined
) {
	const setCountry = useMutation(api.preferences.country.setCountry);
	const region = useLocales()[0]?.regionCode;
	const reported = useRef<string | null>(null);
	const failed = useRef({ count: 0, key: "" });
	const [retry, setRetry] = useState(0);
	const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	// A write can fail after unmount; its retry is then dropped, not left running.
	const mounted = useRef(true);
	const loaded = preferences !== null && preferences !== undefined;
	const stored = preferences?.country;

	// biome-ignore lint/correctness/useExhaustiveDependencies: retry is the trigger: the timer bumps it to try a failed report again.
	// biome-ignore lint/plugin/no-unreasoned-effect: reports the device region to Convex, retrying on a timer.
	useEffect(() => {
		if (!loaded) {
			return;
		}
		const next = regionToReport({
			accountId,
			region,
			reported: reported.current,
			stored,
		});
		if (!next) {
			return;
		}
		const key = `${accountId}:${next}`;
		// Marked before the write lands, so a stored change meanwhile doesn't send it twice.
		reported.current = key;
		setCountry({ regionCode: next })
			.then(() => {
				failed.current = { count: 0, key: "" };
			})
			.catch((err) => {
				console.warn("[country] couldn't save the device region", err);
				if (reported.current !== key) {
					return;
				}
				reported.current = null;
				const count = failed.current.key === key ? failed.current.count + 1 : 1;
				failed.current = { count, key };
				const wait = countryRetryIn(count);
				if (wait !== null && mounted.current) {
					if (retryTimer.current) {
						clearTimeout(retryTimer.current);
					}
					retryTimer.current = setTimeout(() => setRetry((n) => n + 1), wait);
				}
			});
	}, [loaded, stored, accountId, region, retry, setCountry]);

	// biome-ignore lint/plugin/no-unreasoned-effect: clears the retry timer on unmount, and stops a late failure from setting one.
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			if (retryTimer.current) {
				clearTimeout(retryTimer.current);
			}
		};
	}, []);
}
