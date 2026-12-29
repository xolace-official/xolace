import { useEffect, useRef } from "react";

/** Where the keyboard goes on from, once what it was on is gone. */
export const FOCUS_ID = { about: "report-about", outcome: "report-outcome" };

/**
 * When a part of the page goes with the keyboard's place in it, or in its dialog, moves that place
 * to `next` and not back to the top. Leaves it alone when it was anywhere else.
 */
export function useFocusNext(isHere: boolean, next: string) {
	const wasHere = useRef(isHere);
	// biome-ignore lint/plugin/no-unreasoned-effect: the browser drops focus as the part leaves the page, so it can only be moved after
	useEffect(() => {
		if (
			wasHere.current &&
			!isHere &&
			document.activeElement === document.body
		) {
			document.getElementById(next)?.focus({ preventScroll: true });
		}
		wasHere.current = isHere;
	}, [isHere, next]);
}
