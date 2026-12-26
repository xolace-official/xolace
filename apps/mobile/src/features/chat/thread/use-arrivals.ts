import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { announce } from "@/lib/announce";
import { tap } from "@/lib/haptics";
import { readThrough } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import { arrivalsTracker } from "./arrivals";
import type { Outgoing } from "./outgoing";
import { atNewest, type MountedList, useNewestReached } from "./use-at-newest";

/** One value, so that the pill and what is marked read can't disagree. */
interface Seen {
	/** The item that everything there is read through. */
	newest?: TimelineItem["itemId"];
	/** How many of theirs came while they read further up: none once back at the newest. */
	unseen: number;
}

/**
 * A tick once the other person has your message, or a message of theirs lands in front of you.
 * A screen reader is told that yours was blocked and why, then of a card from Xolace. Returns
 * how many of theirs are unseen, and the item they have read through while none is: a thread
 * opens at the newest message.
 */
export function useArrivals(
	items: TimelineItem[] | undefined,
	loading: boolean,
	outgoing: Outgoing[],
	list: MountedList
): { through?: TimelineItem["itemId"]; unseen: number } {
	const [track] = useState(arrivalsTracker);
	const [{ newest, unseen }, setSeen] = useState<Seen>({ unseen: 0 });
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
		const came = arrived.theirs > 0 && !atNewest(list) ? arrived.theirs : 0;
		const last = readThrough(items ?? []);
		// The same value when nothing changed: `outgoing` can be a new list on every render.
		setSeen((before) =>
			came === 0 && before.newest === last
				? before
				: { newest: last, unseen: before.unseen + came }
		);
	}, [focused, items, list, loading, outgoing, track]);
	useNewestReached(list, unseen > 0, () =>
		setSeen((before) => ({ ...before, unseen: 0 }))
	);
	return { through: unseen === 0 ? newest : undefined, unseen };
}
