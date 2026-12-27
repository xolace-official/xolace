import { useEffect, useState } from "react";
import { toast } from "@/components/shared/toast";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import type { Thread } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import type { Outgoing } from "./outgoing";
import { placed } from "./place";
import { joined, useAround } from "./use-around";
import { type MountedList, useNewestReached } from "./use-at-newest";

type ItemId = TimelineItem["itemId"];

/** The part of the chat that the timeline shows. */
export interface Part {
	/** Around an older message, apart from the newest ones. */
	away: boolean;
	/** Another one is another list, that starts at `startAt`. */
	id: number;
	/** Without it, the list starts at its end. */
	startAt?: ItemId;
}

/** The message they went to, lit up for a moment. */
export interface Marked {
	id: number;
	itemId: ItemId;
}

/** Longer than the light takes. After it, scrolling back to the message doesn't light it again. */
const MARK_MS = 2500;

const next =
	(itemId: ItemId) =>
	(before: Marked | undefined): Marked => ({
		id: (before?.id ?? 0) + 1,
		itemId,
	});

interface Place extends Omit<Part, "away"> {
	/**
	 * The messages that the parts on screen are around, the newest first. None at the newest. As
	 * they scroll on, the part before stays: they can have scrolled back to it before the answer.
	 */
	around: ItemId[];
}

const newest = ({ id }: Place): Place => ({ around: [], id: id + 1 });

/** What the timeline shows. `items` newest first. */
interface Showing {
	/** There are newer ones than `items`. */
	hasNewer: boolean;
	items?: TimelineItem[];
	outgoing: Outgoing[];
	/** It goes back to the start of the chat. */
	whole: boolean;
}

/**
 * Going to a message, and what the timeline shows meanwhile. One that is among `latest`, the
 * newest messages, is only scrolled to. Another is asked for with what is around it, which then
 * takes the timeline's place, further each way as they scroll, until they are at the newest.
 */
export function useJump({
	connected,
	conversationId,
	latest,
	list,
	loadOlder,
}: {
	connected: boolean;
	/** The server's, undefined while it can't be asked. */
	conversationId?: Thread["conversationId"];
	latest: Omit<Showing, "hasNewer">;
	list: MountedList;
	/** For `latest`. */
	loadOlder: () => void;
}) {
	const [place, setPlace] = useState<Place>({ around: [], id: 0 });
	const [finding, setFinding] = useState<ItemId>();
	const [marked, setMarked] = useState<Marked>();
	const answers = useAround(
		conversationId,
		finding ? [...place.around, finding] : place.around
	);
	const found = finding && answers[finding];
	const away = place.around.length > 0;
	const [first] = place.around;
	const last = place.around.at(-1);
	const newer = first && answers[first];
	const older = last && answers[last];
	const lost = place.around.some((id) => answers[id] === null);
	const around = joined(place.around.flatMap((id) => answers[id] ?? []));

	const toNewest = () => {
		setFinding(undefined);
		setPlace((before) => (before.around.length > 0 ? newest(before) : before));
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: shows the server's answer once it comes, or says that it can't.
	useEffect(() => {
		if (finding && !connected) {
			setFinding(undefined);
			toast(NEEDS_CONNECTION);
		} else if (finding && found) {
			setPlace(({ id }) => ({
				around: [finding],
				id: id + 1,
				startAt: finding,
			}));
			setMarked(next(finding));
			setFinding(undefined);
		} else if (found === null) {
			toast(COPY.quote.gone);
			setFinding(undefined);
		}
	}, [connected, finding, found]);

	// biome-ignore lint/plugin/no-unreasoned-effect: goes back to the newest once the server no longer shows them this part.
	useEffect(() => {
		if (lost) {
			setPlace(newest);
		}
	}, [lost]);

	// biome-ignore lint/plugin/no-unreasoned-effect: a timer puts the light out.
	useEffect(() => {
		if (marked) {
			const timer = setTimeout(() => setMarked(undefined), MARK_MS);
			return () => clearTimeout(timer);
		}
	}, [marked]);

	// Its end is the newest message, so the same list goes on as the newest part.
	useNewestReached(list, newer ? !newer.hasNewer : false, () =>
		setPlace(({ id, startAt }) => ({ around: [], id, startAt }))
	);

	const showing: Showing = away
		? {
				hasNewer: around?.hasNewer ?? true,
				items: around && placed(around.page),
				outgoing: [],
				whole: around ? !around.hasOlder : false,
			}
		: { ...latest, hasNewer: false };
	const has = (id: ItemId, some: TimelineItem[] = []) =>
		some.some((item) => item.itemId === id);
	return {
		finding,
		goTo: (to: ItemId) => {
			setFinding(undefined);
			if (has(to, showing.items)) {
				setMarked(next(to));
			} else if (has(to, latest.items)) {
				setPlace(({ id }) => ({ around: [], id: id + 1, startAt: to }));
				setMarked(next(to));
			} else if (connected) {
				setFinding(to);
			} else {
				toast(NEEDS_CONNECTION);
			}
		},
		loadNewer: () => {
			// A card can stand first, or one of theirs that was blocked. Nothing is around a card, and
			// the other goes once they edit it.
			const from = newer?.page.find(
				({ state, type }) => type !== "card" && state === "released"
			)?.itemId;
			if (first && newer?.hasNewer && from) {
				setPlace((before) => ({ ...before, around: [from, first] }));
			}
		},
		loadOlder: () => {
			const from = older?.page.at(-1)?.itemId;
			if (!away) {
				loadOlder();
			} else if (last && older?.hasOlder && from) {
				setPlace((before) => ({ ...before, around: [last, from] }));
			}
		},
		marked,
		part: { away, id: place.id, startAt: place.startAt },
		showing,
		toNewest,
	};
}
