import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { toast } from "@/components/shared/toast";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import type { Thread } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import type { Outgoing } from "./outgoing";
import { placed } from "./place";
import { type MountedList, useNewestReached } from "./use-at-newest";

type ItemId = TimelineItem["itemId"];
type Around = NonNullable<FunctionReturnType<typeof api.chat.reads.around>>;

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
	/** The message that the part on screen is around. Absent at the newest. */
	at?: ItemId;
}

const newest = ({ id }: Place): Place => ({ id: id + 1 });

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
	const [place, setPlace] = useState<Place>({ id: 0 });
	const [finding, setFinding] = useState<ItemId>();
	const [marked, setMarked] = useState<Marked>();
	/** The last answer, for while the next one is on its way. */
	const [held, setHeld] = useState<Around>();
	const itemId = finding ?? place.at;
	const answer = useQuery(
		api.chat.reads.around,
		conversationId && itemId ? { conversationId, itemId } : "skip"
	);
	const now = finding ? undefined : answer;
	const around = place.at ? (now ?? held) : undefined;

	const toNewest = () => {
		setFinding(undefined);
		setPlace((before) => (before.at ? newest(before) : before));
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: shows the server's answer once it comes, or says that it can't.
	useEffect(() => {
		if (finding && !connected) {
			setFinding(undefined);
			toast(NEEDS_CONNECTION);
		} else if (answer) {
			setHeld(answer);
			if (finding) {
				setPlace(({ id }) => ({ at: finding, id: id + 1, startAt: finding }));
				setMarked(next(finding));
				setFinding(undefined);
			}
		} else if (answer === null) {
			if (finding) {
				toast(COPY.quote.gone);
			}
			setFinding(undefined);
			setPlace((before) => (finding || !before.at ? before : newest(before)));
		}
	}, [answer, connected, finding]);

	// biome-ignore lint/plugin/no-unreasoned-effect: a timer puts the light out.
	useEffect(() => {
		if (marked) {
			const timer = setTimeout(() => setMarked(undefined), MARK_MS);
			return () => clearTimeout(timer);
		}
	}, [marked]);

	// Its end is the newest message, so the same list goes on as the newest part.
	useNewestReached(list, now ? !now.hasNewer : false, () =>
		setPlace(({ id, startAt }) => ({ id, startAt }))
	);

	const items = around && placed(around.page);
	const showing: Showing = items
		? {
				hasNewer: around.hasNewer,
				items,
				outgoing: [],
				whole: !around.hasOlder,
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
				setPlace(({ id }) => ({ id: id + 1, startAt: to }));
				setMarked(next(to));
			} else if (connected) {
				setFinding(to);
			} else {
				toast(NEEDS_CONNECTION);
			}
		},
		loadNewer: () => {
			// A card can stand first, and nothing is around one: it has no place of its own.
			const last = now?.page.find((item) => item.type !== "card");
			if (now?.hasNewer && last) {
				setPlace((before) => ({ ...before, at: last.itemId }));
			}
		},
		loadOlder: () => {
			if (!around) {
				loadOlder();
			} else if (now?.hasOlder) {
				setPlace((before) => ({ ...before, at: now.page.at(-1)?.itemId }));
			}
		},
		marked,
		part: { away: around !== undefined, id: place.id, startAt: place.startAt },
		showing,
		toNewest,
	};
}
