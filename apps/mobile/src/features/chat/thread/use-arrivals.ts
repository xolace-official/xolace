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

type ItemId = TimelineItem["itemId"];

/** How far it goes. */
interface Extent {
	/** The newest card. It is read by being seen: nothing is ever read through one. */
	card?: ItemId;
	/** The item that everything there would be read through. */
	item?: ItemId;
}

/** One value, so that the pill and what is marked read can't disagree. */
interface Seen {
	/** All that is loaded. */
	last: Extent;
	/** What they have read: `last`, as it was when they were at the newest message. */
	through: Extent;
	/** Those of theirs that came while they read further up: none once back at the newest. */
	unseen: ItemId[];
}

const isSame = (a: Extent, b: Extent) => a.card === b.card && a.item === b.item;

const newestCard = (items: TimelineItem[]): ItemId | undefined =>
	items
		.filter(({ card }) => card)
		.reduce<TimelineItem | undefined>(
			(last, item) => (last && last.createdAt >= item.createdAt ? last : item),
			undefined
		)?.itemId;

/** Something has come that they haven't been at the newest message to see. */
const isBehind = ({ last, through, unseen }: Seen) =>
	unseen.length > 0 || !isSame(last, through);

/** An announcement that staff delete leaves nothing to scroll down to. A chat keeps a line there. */
const stillThere = (unseen: Seen["unseen"], items: TimelineItem[]) =>
	unseen.filter((id) => items.some(({ itemId }) => itemId === id));

/** What they have seen once they are at the newest message. */
const allOf = ({ last }: Seen): Seen => ({ last, through: last, unseen: [] });

/**
 * A tick once the other person has your message, or a message of theirs lands in front of you.
 * `said` hears what a screen reader is to be told of. Returns how many of theirs are unseen, the
 * item they have read through and the newest card they have seen. Those two move only while they are
 * at the newest message, whatever an older page brings. `part`: what the list shows, or is about to.
 */
export function useArrivals(
	{ items, loading, official, outgoing, sentEdits }: Shown,
	list: MountedList,
	part: Part,
	said: Said
): { card?: ItemId; through?: ItemId; unseen: number } {
	// The end of an older part isn't the newest message, nor is where a list that isn't there yet
	// is going to start.
	const away = part.away || (list === null && part.startAt !== undefined);
	const [track] = useState(arrivalsTracker);
	const [seen, setSeen] = useState<Seen>({
		last: {},
		through: {},
		unseen: [],
	});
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
				last: {
					card: newestCard(items ?? []) ?? before.last.card,
					item: readThrough(items ?? []) ?? before.last.item,
				},
				unseen: official && items ? stillThere(unseen, items) : unseen,
			};
			// With no list on screen they are where they were. A thread opens at the newest.
			const after = (atEnd ?? !isBehind(before)) ? allOf(now) : now;
			// The same value when nothing changed: `outgoing` can be a new list on every render.
			return isSame(after.last, before.last) &&
				isSame(after.through, before.through) &&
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
	const { card, item } = seen.through;
	return { card, through: item, unseen: seen.unseen.length };
}
