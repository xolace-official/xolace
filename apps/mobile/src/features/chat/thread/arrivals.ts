import type { TimelineItem } from "../item-text";
import type { Draft } from "../outbox/drafts";
import type { Outgoing } from "./outgoing";

/** What one update of the thread brought that wasn't there before. */
interface Arrivals {
	/** Why the check blocked each of yours that it did, in the server's words. */
	blocked: string[];
	/** The same for each edit of yours. */
	blockedEdits: string[];
	/** A card from Xolace. */
	card: boolean;
	/** One of yours that you watched being sent is with the other person now. */
	sent: boolean;
	/** How many messages of theirs. */
	theirs: number;
}

export interface Update {
	items: TimelineItem[] | undefined;
	/** An older page is on its way. */
	loading: boolean;
	outgoing: Outgoing[];
	sentEdits: Draft["sentEdits"];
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
	const newlyBlocked = blockedEditsTracker();
	/** The oldest loaded: newer again if the server starts its pages over. */
	let oldest: TimelineItem | undefined;
	/** The highest `ordinal` loaded. None is past it as the thread opens. */
	let released = Number.POSITIVE_INFINITY;
	let wasLoading = true;
	return ({ items, loading, outgoing, sentEdits }: Update): Arrivals => {
		const arrived: Arrivals = {
			blocked: [],
			blockedEdits: [],
			card: false,
			sent: false,
			theirs: 0,
		};
		if (!items) {
			wasLoading = true;
			return arrived;
		}
		arrived.blockedEdits = newlyBlocked(items, sentEdits);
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

/** Finds the edits that were blocked since you saw them leave or being checked, each once. */
function blockedEditsTracker() {
	const known = new Set<string>();
	/** The messages whose edit you've seen on its way. */
	const watched = new Set<string>();
	return (items: TimelineItem[], sentEdits: Update["sentEdits"] = {}) => {
		const reasons: string[] = [];
		for (const { edit, itemId } of items) {
			if (edit?.blocked && !known.has(edit.editId)) {
				known.add(edit.editId);
				if (watched.delete(itemId)) {
					reasons.push(edit.blocked.text);
				}
			}
		}
		// After those above: one that was blocked before isn't the one that leaves now.
		for (const item of items) {
			const leaving = sentEdits[item.itemId];
			if (editIsChecked(item) || (leaving && !leaving.refusal)) {
				watched.add(item.itemId);
			}
		}
		return reasons;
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

const editIsChecked = ({ edit }: TimelineItem) =>
	edit !== undefined && !edit.blocked;

/**
 * A card whose message is still being checked: its block, if it comes, is said first. One for an
 * edit doesn't stand beside its message, so any edit still being checked can be the one.
 */
const waitsToBeSaid = ({ card, place }: TimelineItem, items: TimelineItem[]) =>
	card !== undefined &&
	items.some(
		(item) => (item.place === place && isChecked(item)) || editIsChecked(item)
	);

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
