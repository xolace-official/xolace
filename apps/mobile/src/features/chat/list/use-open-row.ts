import { useEffect, useRef } from "react";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

/** The list's one row that is swiped open. */
export interface OpenRow {
	close: () => void;
	/** Shuts the one that was. */
	opened: (row: SwipeableMethods) => void;
}

/** `order`: the chats as they stand. Its buttons must not move under a finger about to tap one. */
export function useOpenRow(order: string): OpenRow {
	const open = useRef<SwipeableMethods | null>(null);
	const last = useRef(order);
	// biome-ignore lint/plugin/no-unreasoned-effect: shuts the native row that is open once the chats change places.
	useEffect(() => {
		if (last.current !== order) {
			last.current = order;
			open.current?.close();
			open.current = null;
		}
	}, [order]);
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
