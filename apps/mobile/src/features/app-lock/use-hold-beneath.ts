import { useEffect, useLayoutEffect } from "react";
import { dropHeldToast, holdToasts } from "@/components/shared/toast";
import type { AppLockStatus } from "@/features/app-lock/app-lock-types";
import { quietAnnouncements } from "@/lib/announce";
import {
	dropRoute,
	holdNavigation,
	rememberLockAtLaunch,
} from "@/lib/navigation-gate";

/**
 * While covered, nothing new shows, speaks or opens beneath: a toast waits for unlock (only
 * the latest), announcements are dropped, and a route the app starts by itself waits (only
 * the latest). Speech comes back first, so the toast that waited is read out when it
 * shows, and the route that waited opens last.
 */
export function holdBeneath(covered: boolean) {
	quietAnnouncements(covered);
	holdToasts(covered);
	holdNavigation(covered);
}

/**
 * Follows the cover from a layout effect, so the first render and an account change hold
 * before any passive effect beneath can toast. An unmount (a sign-out while locked) drops
 * what waited, so it never shows on the signed-out screens. Whether the lock is on is kept
 * for the next launch, whose link is rewritten before the setting is read.
 */
export function useHoldBeneath(covered: boolean, status: AppLockStatus) {
	useLayoutEffect(() => {
		holdBeneath(covered);
	}, [covered]);
	useEffect(() => {
		if (status !== "loading") {
			rememberLockAtLaunch(status !== "off");
		}
	}, [status]);
	useLayoutEffect(
		() => () => {
			dropHeldToast();
			dropRoute();
			holdBeneath(false);
			rememberLockAtLaunch(false);
		},
		[]
	);
}
