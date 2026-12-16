import { useLayoutEffect } from "react";
import { holdToasts } from "@/components/shared/toast";

/** While covered, nothing new shows beneath: a toast waits for unlock (only the latest). */
export function holdBeneath(covered: boolean) {
	holdToasts(covered);
}

/**
 * Follows the cover from a layout effect, so the first render and an account change hold
 * before any passive effect beneath can toast. An unmount lets go.
 */
export function useHoldBeneath(covered: boolean) {
	useLayoutEffect(() => {
		holdBeneath(covered);
	}, [covered]);
	useLayoutEffect(() => () => holdBeneath(false), []);
}
