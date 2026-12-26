import type { TimelineItem } from "../item-text";
import type { Outgoing } from "./outgoing";

/** What one update of the thread brought that wasn't there before. */
interface Arrivals {
	/** Why the check blocked each of yours that it did, in the server's words. */
	blocked: string[];
	/** A card from Xolace. */
	card: boolean;
	/** One of yours that you watched being sent is with the other person now. */
	sent: boolean;
	/** How many messages of theirs. */
	theirs: number;
}

interface Update {
	items: TimelineItem[] | undefined;
	/** An older page is on its way. */
	loading: boolean;
	outgoing: Outgoing[];
}

/**
 * Tells what has just arrived from what was there as the thread opened, or came with an older
 * page. It goes by the items themselves, not their order: a message the check held for longer
 * arrives above ones already there.
 */
export function arrivalsTracker() {
	/** Yours that you've seen leave, or being checked. */
	const checking = new Set<string>();
	const known = new Set<string>();
	/** The oldest loaded: newer again if the server starts its pages over. */
	let oldest: TimelineItem | undefined;
	/** The highest `ordinal` loaded. None is past it as the thread opens. */
	let released = Number.POSITIVE_INFINITY;
	let wasLoading = true;
	return ({ items, loading, outgoing }: Update): Arrivals => {
		const arrived: Arrivals = {
			blocked: [],
			card: false,
			sent: false,
			theirs: 0,
		};
		if (!items) {
			wasLoading = true;
			return arrived;
		}
		for (const key of onTheirWay(items, outgoing)) {
			checking.add(key);
		}
		const pageCame = wasLoading && !loading;
		// Its place now: what an older page brings can move it.
		const from =
			items.find((item) => oldest && keyOf(item) === keyOf(oldest)) ?? oldest;
		// By release, so a message let through late is new, however far up it stands. A card has
		// no `ordinal`, and goes by its place.
		const wasThere = ({ ordinal, place }: TimelineItem) =>
			ordinal === undefined ? !from || place < from.place : ordinal <= released;
		const unknown = items.filter(
			(item) => !(isChecked(item) || known.has(keyOf(item)))
		);
		for (const item of unknown) {
			const watched = checking.has(keyOf(item));
			if (pageCame && wasThere(item) && !watched) {
				known.add(keyOf(item));
			} else if (!waitsToBeSaid(item, items)) {
				known.add(keyOf(item));
				note(arrived, item, watched);
			}
		}
		oldest = items.at(-1) ?? oldest;
		// Kept while a page has nothing released: the next one can still be what was there.
		released =
			Math.max(0, ...items.map(({ ordinal }) => ordinal ?? 0)) || released;
		wasLoading = loading;
		return arrived;
	};
}

/**
 * Settled fast, a message is never seen pending: only leaving, then sent or blocked. It can
 * still be leaving once it is settled, until the send itself is answered.
 */
const onTheirWay = (items: TimelineItem[], outgoing: Outgoing[]) => [
	...outgoing.map(({ clientId }) => clientId),
	...items.filter(isChecked).map(keyOf),
];

const keyOf = (item: TimelineItem) => item.clientId ?? item.itemId;

/** Only its author has a message that the check hasn't decided on. */
const isChecked = ({ state }: TimelineItem) => state === "pending";

/** A card whose message is still being checked: its block, if it comes, is said first. */
const waitsToBeSaid = ({ card, place }: TimelineItem, items: TimelineItem[]) =>
	card !== undefined &&
	items.some((item) => item.place === place && isChecked(item));

/** `watched` is one of yours that you saw being sent. */
function note(
	arrived: Arrivals,
	{ blocked, card, mine, type }: TimelineItem,
	watched: boolean
) {
	if (watched && blocked) {
		arrived.blocked.push(blocked.text);
	} else if (watched) {
		arrived.sent = true;
	} else if (card) {
		arrived.card = true;
	} else if (type === "message" && !mine) {
		arrived.theirs += 1;
	}
}
