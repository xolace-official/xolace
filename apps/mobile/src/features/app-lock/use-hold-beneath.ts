import { useLayoutEffect } from "react";
import { dropHeldToast, holdToasts } from "@/components/shared/toast";

/** While covered, nothing new shows beneath: a toast waits for unlock (only the latest). */
export function holdBeneath(covered: boolean) {
	holdToasts(covered);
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
			holdBeneath(false);
		},
		[]
	);
}
