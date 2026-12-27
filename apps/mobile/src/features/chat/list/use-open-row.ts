import { useEffect, useRef } from "react";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

/** The list's one row that is swiped open. */
export interface OpenRow {
	close: () => void;
	/** Shuts the one that was. */
	opened: (row: SwipeableMethods) => void;
}

/**
 * `rows`: the chats as they stand, and what their buttons do. Neither may change under a finger
 * about to tap one.
 */
export function useOpenRow(rows: string): OpenRow {
	const open = useRef<SwipeableMethods | null>(null);
	const last = useRef(rows);
	// biome-ignore lint/plugin/no-unreasoned-effect: shuts the native row that is open once the chats or their buttons change.
	useEffect(() => {
		if (last.current !== rows) {
			last.current = rows;
			open.current?.close();
			open.current = null;
		}
	}, [rows]);
	return {
		close: () => {
			open.current?.close();
			open.current = null;
		},
		opened: (row) => {
			if (open.current !== row) {
				open.current?.close();
			}
			open.current = row;
		},
	};
}
