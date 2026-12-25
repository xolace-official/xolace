import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { announce } from "@/lib/announce";
import { tap } from "@/lib/haptics";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import { arrivalsTracker } from "./arrivals";
import type { Outgoing } from "./outgoing";

/**
 * A tick once the other person has your message, or a message of theirs lands in front of you.
 * A screen reader is told that yours was blocked and why, then of a card from Xolace. Returns
 * how many of theirs have come since the thread opened.
 */
export function useArrivals(
	items: TimelineItem[] | undefined,
	loading: boolean,
	outgoing: Outgoing[]
): number {
	const [track] = useState(arrivalsTracker);
	const [theirs, setTheirs] = useState(0);
	const focused = useIsFocused();
	// biome-ignore lint/plugin/no-unreasoned-effect: a haptic, announcements and a count when the server's list changes; asked again of the same list, there is nothing new.
	useEffect(() => {
		const arrived = track({ items, loading, outgoing });
		for (const reason of arrived.blocked) {
			announce(COPY.blocked.spoken(reason));
		}
		if (arrived.card) {
			announce(COPY.card.arrived, { queue: true });
		}
		if (arrived.sent || (focused && arrived.theirs > 0)) {
			tap();
		}
		setTheirs((before) => before + arrived.theirs);
	}, [focused, items, loading, outgoing, track]);
	return theirs;
}
