import { useLayoutEffect } from "react";
import { dropHeldToast, holdToasts } from "@/components/shared/toast";
import { quietAnnouncements } from "@/lib/announce";
import { dropRoute, holdNavigation } from "@/lib/navigation-gate";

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
 * what waited, so it never shows on the signed-out screens.
 */
export function useHoldBeneath(covered: boolean) {
	useLayoutEffect(() => {
		holdBeneath(covered);
	}, [covered]);
	useLayoutEffect(
		() => () => {
			dropHeldToast();
			dropRoute();
			holdBeneath(false);
		},
		[]
	);
}
