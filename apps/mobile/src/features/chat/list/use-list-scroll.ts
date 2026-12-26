import type { LegendListRef } from "@legendapp/list/react-native";
import { useEffect, useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { tap } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { belowFold, type ChatRow, type Filter } from "./list-model";

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/** How far past the top a pull goes to switch the filter. */
const PULL = 90;
/** Pulling the search field back out is not yet a pull. */
const SEARCH_FIELD = 60;
/** On iOS a row's worth of the list is behind the tab bar. */
const UNDER_TABS = process.env.EXPO_OS === "ios" ? 1 : 0;

interface Drag {
	/** Far enough to switch as they let go. */
	armed: boolean;
	fromTop: boolean;
	/** Where the list rests under the header: below zero on iOS, by the header's height. */
	top: number;
}

const offsetOf = (event: ScrollEvent) => event.nativeEvent.contentOffset.y;

/**
 * What the list's scrolling does besides scroll: the pill for unread chats further down, a hard
 * pull from the top (`onPull`), and `away`, whether they have left the top. `onPull` is absent
 * while a pull does nothing.
 */
export function useListScroll(
	rows: ChatRow[],
	filter: Filter,
	onPull?: () => void
) {
	const reduced = useEffectiveReducedMotion();
	const list = useRef<LegendListRef | null>(null);
	const [lastOnScreen, setLastOnScreen] = useState(Number.POSITIVE_INFINITY);
	const [away, setAway] = useState(false);
	const drag = useRef<Drag>({ armed: false, fromTop: false, top: 0 });
	const shown = useRef(filter);
	// biome-ignore lint/plugin/no-unreasoned-effect: moves the native list, which shows other chats now, back to its top.
	useEffect(() => {
		if (shown.current !== filter && away) {
			const { top } = drag.current;
			list.current?.getNativeScrollRef()?.scrollTo({ animated: false, y: top });
		}
		shown.current = filter;
	}, [away, filter]);
	const below = belowFold(rows, lastOnScreen, UNDER_TABS);

	return {
		away,
		below: below.count,
		list,
		scroll: {
			onMomentumScrollEnd: (event: ScrollEvent) => {
				drag.current.top = Math.min(drag.current.top, offsetOf(event));
			},
			onScroll: (event: ScrollEvent) => {
				const y = offsetOf(event);
				const { armed, fromTop, top } = drag.current;
				setAway(y > top + SEARCH_FIELD);
				const far = fromTop && onPull !== undefined && top - y > PULL;
				if (far !== armed) {
					drag.current.armed = far;
					if (far) {
						tap();
					}
				}
			},
			onScrollBeginDrag: (event: ScrollEvent) => {
				const y = offsetOf(event);
				const top = drag.current.top === 0 ? Math.min(0, y) : drag.current.top;
				drag.current = { armed: false, fromTop: y <= top + SEARCH_FIELD, top };
			},
			onScrollEndDrag: () => {
				const { armed } = drag.current;
				drag.current.armed = false;
				drag.current.fromTop = false;
				if (armed) {
					onPull?.();
				}
			},
			onViewableItemsChanged: ({
				viewableItems,
			}: {
				viewableItems: { index: number; isViewable: boolean }[];
			}) => {
				const seen = viewableItems
					.filter(({ isViewable }) => isViewable)
					.map(({ index }) => index);
				setLastOnScreen(
					seen.length > 0 ? Math.max(...seen) : Number.POSITIVE_INFINITY
				);
			},
		},
		toBelow: () => {
			if (below.first >= 0) {
				list.current?.scrollToIndex({
					animated: !reduced,
					index: below.first,
					viewPosition: 0.5,
				});
			}
		},
	};
}
