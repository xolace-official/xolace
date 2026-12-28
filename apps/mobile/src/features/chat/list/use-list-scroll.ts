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

interface Drag {
	/** Far enough to switch as they let go. */
	armed: boolean;
	fromTop: boolean;
	/** By their finger or after it, when a pull can hold the list past its top. */
	moving: boolean;
	/** Where the list rests under the header: below zero on iOS, by the header's height. */
	top: number;
}

const ANDROID = process.env.EXPO_OS === "android";
/** The list goes back to where iOS's title is small: where it is large, it grows and the list jumps. */
const LARGE_TITLE = 52;
const STILL: Drag = { armed: false, fromTop: false, moving: false, top: 0 };

const offsetOf = (event: ScrollEvent) => event.nativeEvent.contentOffset.y;

/**
 * What the list's scrolling does besides scroll: the pill for unread chats further down, a hard
 * pull from the top (`onPull`), and `away`, whether they have left the top. `onPull` is absent
 * while a pull does nothing. `covered`: how many rows a bar hides at the bottom.
 */
export function useListScroll(
	rows: ChatRow[],
	filter: Filter,
	{
		covered,
		onPull,
		query,
		toRequests,
	}: {
		covered: number;
		onPull?: () => void;
		query: string;
		/** New each time they come for what is over the list. */
		toRequests?: string;
	}
) {
	const reduced = useEffectiveReducedMotion();
	const list = useRef<LegendListRef | null>(null);
	const [onScreen, setOnScreen] = useState<string[]>([]);
	const [away, setAway] = useState(false);
	const drag = useRef({ ...STILL });
	/** The first `top`, before the search field is out. */
	const rest = useRef<number | undefined>(undefined);
	const shown = useRef({ filter, query, toRequests });
	// biome-ignore lint/plugin/no-unreasoned-effect: moves the native list, which shows other chats now, back to its top.
	useEffect(() => {
		const last = shown.current;
		shown.current = { filter, query, toRequests };
		// Android holds on to a row that a search or its end moved, even from the top.
		const searched = last.query !== query && ANDROID;
		const asked = last.filter !== filter || last.toRequests !== toRequests;
		if (searched || (asked && away)) {
			const y = ANDROID ? 0 : (rest.current ?? 0) + LARGE_TITLE;
			list.current?.getNativeScrollRef()?.scrollTo({ animated: false, y });
		}
	}, [away, filter, query, toRequests]);
	const learnTop = (y: number) => {
		rest.current = rest.current ?? y;
		drag.current.top = Math.min(drag.current.top, y);
	};
	const below = belowFold(rows, onScreen, covered);

	return {
		away,
		below: below.count,
		list,
		scroll: {
			onMomentumScrollBegin: () => {
				drag.current.moving = true;
			},
			onMomentumScrollEnd: (event: ScrollEvent) => {
				drag.current.moving = false;
				learnTop(offsetOf(event));
			},
			onScroll: (event: ScrollEvent) => {
				const y = offsetOf(event);
				if (!drag.current.moving) {
					learnTop(y);
				}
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
				if (!drag.current.moving) {
					learnTop(y);
				}
				const { top } = drag.current;
				const fromTop = y <= top + SEARCH_FIELD;
				drag.current = { armed: false, fromTop, moving: true, top };
			},
			onScrollEndDrag: (event: ScrollEvent) => {
				const { armed, top } = drag.current;
				// Let go past the top, it still has to spring back.
				drag.current = { ...STILL, moving: offsetOf(event) < top, top };
				if (armed) {
					onPull?.();
				}
			},
			onViewableItemsChanged: ({
				viewableItems,
			}: {
				viewableItems: { isViewable: boolean; item: ChatRow }[];
			}) => {
				// Not called when the same chats only change places.
				setOnScreen(
					viewableItems
						.filter(({ isViewable }) => isViewable)
						.map(({ item }) => item.id)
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
