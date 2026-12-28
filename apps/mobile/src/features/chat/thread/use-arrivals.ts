import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { tap } from "@/lib/haptics";
import { readThrough } from "../chat-model";
import type { TimelineItem } from "../item-text";
import { arrivalsTracker, type Update } from "./arrivals";
import type { Said } from "./said";
import { atNewest, type MountedList, useNewestReached } from "./use-at-newest";
import type { Part } from "./use-jump";

interface Shown extends Update {
	/** Xolace's own thread. */
	official: boolean;
}

/** One value, so that the pill and what is marked read can't disagree. */
interface Seen {
	/** The item that everything loaded would be read through. */
	last?: TimelineItem["itemId"];
	/** The item they have read through: `last`, as it was when they were at the newest message. */
	through?: TimelineItem["itemId"];
	/** Those of theirs that came while they read further up: none once back at the newest. */
	unseen: TimelineItem["itemId"][];
}

/** Something has come that they haven't been at the newest message to see. */
const isBehind = ({ last, through, unseen }: Seen) =>
	unseen.length > 0 || last !== through;

/** An announcement that staff delete leaves nothing to scroll down to. A chat keeps a line there. */
const stillThere = (unseen: Seen["unseen"], items: TimelineItem[]) =>
	unseen.filter((id) => items.some(({ itemId }) => itemId === id));

/** What they have seen once they are at the newest message. */
const allOf = ({ last }: Seen): Seen => ({ last, through: last, unseen: [] });

/**
 * A tick once the other person has your message, or a message of theirs lands in front of you.
 * `said` hears what a screen reader is to be told of. Returns how many of theirs are unseen, and
 * the item they have read through. That moves only while they are at the newest message, whatever
 * an older page brings. `part`: what the list shows, or is about to.
 */
export function useArrivals(
	{ items, loading, official, outgoing, sentEdits }: Shown,
	list: MountedList,
	part: Part,
	said: Said
): Pick<Seen, "through"> & { unseen: number } {
	// The end of an older part isn't the newest message, nor is where a list that isn't there yet
	// is going to start.
	const away = part.away || (list === null && part.startAt !== undefined);
	const [track] = useState(arrivalsTracker);
	const [seen, setSeen] = useState<Seen>({ unseen: [] });
	const focused = useIsFocused();
	// biome-ignore lint/plugin/no-unreasoned-effect: a haptic, what is to be announced and a count when the server's list changes; asked again of the same list, there is nothing new.
	useEffect(() => {
		const arrived = track({ items, loading, outgoing, sentEdits });
		said.arrived(arrived);
		if (arrived.sent || (focused && arrived.theirs.length > 0)) {
			tap();
		}
		const atEnd = away ? false : list && atNewest(list);
		setSeen((before) => {
			const unseen = [...before.unseen, ...arrived.theirs];
			const now = {
				...before,
				last: readThrough(items ?? []) ?? before.last,
				unseen: official && items ? stillThere(unseen, items) : unseen,
			};
			// With no list on screen they are where they were. A thread opens at the newest.
			const after = (atEnd ?? !isBehind(before)) ? allOf(now) : now;
			// The same value when nothing changed: `outgoing` can be a new list on every render.
			return after.last === before.last &&
				after.through === before.through &&
				String(after.unseen) === String(before.unseen)
				? before
				: after;
		});
	}, [
		away,
		focused,
		items,
		list,
		loading,
		official,
		outgoing,
		said,
		sentEdits,
		track,
	]);
	useNewestReached(away ? null : list, isBehind(seen), () => setSeen(allOf));
	return { through: seen.through, unseen: seen.unseen.length };
}
