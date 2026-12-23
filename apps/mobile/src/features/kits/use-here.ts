import { useFocusEffect } from "expo-router";
import { useRef } from "react";

/**
 * Whether this screen is still in front, for what comes back after seconds: it
 * opens, moves and says nothing over another screen once they've left. A screen
 * under another one stays mounted, so leaving is losing focus.
 */
export function useHere() {
	const here = useRef<boolean>(true);
	useFocusEffect(() => {
		here.current = true;
		return () => {
			here.current = false;
		};
	});
	return here;
}
