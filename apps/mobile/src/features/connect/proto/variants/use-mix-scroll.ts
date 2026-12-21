// PROTOTYPE (throwaway, #1275). Two scroll touches from the survey. The unread-below pill
// (rakazo): how many unread chats sit under the last row on screen, and a jump to the first.
// Pull to filter (Signal): from the top, pull past 90 pt, feel the tap, let go, and the list
// flips between All and Unread.
import type { LegendListRef } from "@legendapp/list/react-native";
import { useRef, useState } from "react";
import { tap } from "@/lib/haptics";
import type { ScrollHooks } from "../parts/list-shell";
import type { ProtoChat } from "../proto-model";
import { actions, useProtoConnect } from "../use-proto-connect";

const PULL = 90;
const UNDER_CHROME = 1;

interface Drag {
	armed: boolean;
	atTop: boolean;
	rest: number;
	start: number;
}

export function useMixScroll(rows: ProtoChat[], q: string) {
	const { filter } = useProtoConnect();
	const listRef = useRef<LegendListRef | null>(null);
	const [lastSeen, setLastSeen] = useState(Number.POSITIVE_INFINITY);
	const drag = useRef<Drag>({
		armed: false,
		atTop: false,
		rest: 0,
		start: 0,
	});
	const pullable = !q && (filter === "all" || filter === "unread");

	const below = rows
		.map((c, i) => ({ c, i }))
		.filter(({ c, i }) => i > lastSeen && c.unread > 0 && c.muted === null);

	const scroll: ScrollHooks = {
		listRef,
		onScroll: (e) => {
			const d = drag.current;
			if (!(d.atTop && pullable)) {
				return;
			}
			const pulled = d.start - e.nativeEvent.contentOffset.y;
			if (pulled > PULL !== d.armed) {
				d.armed = pulled > PULL;
				if (d.armed) {
					tap();
				}
			}
		},
		onScrollBeginDrag: (e) => {
			const { y } = e.nativeEvent.contentOffset;
			const d = drag.current;
			d.rest = Math.min(d.rest, y);
			d.start = y;
			d.atTop = y <= d.rest + 4;
			d.armed = false;
		},
		onScrollEndDrag: () => {
			const d = drag.current;
			if (d.armed) {
				actions.setFilter(filter === "unread" ? "all" : "unread");
			}
			d.armed = false;
			d.atTop = false;
		},
		onViewableItemsChanged: ({ viewableItems }) => {
			const seen = viewableItems
				.filter((v) => v.isViewable)
				.map((v) => v.index);
			// The list runs under the floating tab bar, so the last "viewable" row is hidden
			// behind it, not seen.
			setLastSeen(
				seen.length > 0
					? Math.max(...seen) - UNDER_CHROME
					: Number.POSITIVE_INFINITY
			);
		},
	};

	const jump = () => {
		const [first] = below;
		if (first) {
			listRef.current?.scrollToIndex({
				animated: true,
				index: first.i,
				viewPosition: 0.5,
			});
		}
	};

	return { below: below.length, jump, scroll };
}
