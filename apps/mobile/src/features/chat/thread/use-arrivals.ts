import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { announce } from "@/lib/announce";
import { tap } from "@/lib/haptics";
import { readThrough } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import { arrivalsTracker, type Update } from "./arrivals";
import { atNewest, type MountedList, useNewestReached } from "./use-at-newest";
import type { Part } from "./use-jump";

/** One value, so that the pill and what is marked read can't disagree. */
interface Seen {
	/** The item that everything loaded would be read through. */
	last?: TimelineItem["itemId"];
	/** The item they have read through: `last`, as it was when they were at the newest message. */
	through?: TimelineItem["itemId"];
	/** How many of theirs came while they read further up: none once back at the newest. */
	unseen: number;
}

/** Something has come that they haven't been at the newest message to see. */
const isBehind = ({ last, through, unseen }: Seen) =>
	unseen > 0 || last !== through;

/** What they have seen once they are at the newest message. */
const allOf = ({ last }: Seen): Seen => ({ last, through: last, unseen: 0 });

/**
 * A tick once the other person has your message, or a message of theirs lands in front of you.
 * A screen reader is told that yours, or an edit of one, was blocked and why, then of a card
 * from Xolace. Returns how many of theirs are unseen, and the item they have read through. That
 * moves only while they are at the newest message, whatever an older page brings. `part`: what
 * the list shows, or is about to.
 */
export function useArrivals(
	{ items, loading, outgoing, sentEdits }: Update,
	list: MountedList,
	part: Part
): Pick<Seen, "through" | "unseen"> {
	// The end of an older part isn't the newest message, nor is where a list that isn't there yet
	// is going to start.
	const away = part.away || (list === null && part.startAt !== undefined);
	const [track] = useState(arrivalsTracker);
	const [seen, setSeen] = useState<Seen>({ unseen: 0 });
	const focused = useIsFocused();
	// biome-ignore lint/plugin/no-unreasoned-effect: a haptic, announcements and a count when the server's list changes; asked again of the same list, there is nothing new.
	useEffect(() => {
		const arrived = track({ items, loading, outgoing, sentEdits });
		for (const reason of arrived.blocked) {
			announce(COPY.blocked.spoken(reason));
		}
		for (const reason of arrived.blockedEdits) {
			announce(COPY.unsentEdit.spoken(reason));
		}
		if (arrived.card) {
			announce(COPY.card.arrived, { queue: true });
		}
		if (arrived.sent || (focused && arrived.theirs > 0)) {
			tap();
		}
		const atEnd = away ? false : list && atNewest(list);
		setSeen((before) => {
			const now = {
				...before,
				last: readThrough(items ?? []) ?? before.last,
				unseen: before.unseen + arrived.theirs,
			};
			// With no list on screen they are where they were. A thread opens at the newest.
			const after = (atEnd ?? !isBehind(before)) ? allOf(now) : now;
			// The same value when nothing changed: `outgoing` can be a new list on every render.
			return after.last === before.last &&
				after.through === before.through &&
				after.unseen === before.unseen
				? before
				: after;
		});
	}, [away, focused, items, list, loading, outgoing, sentEdits, track]);
	useNewestReached(away ? null : list, isBehind(seen), () => setSeen(allOf));
	return seen;
}
