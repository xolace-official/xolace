import {
	type AnnouncementRun,
	announcementRuns,
	CHAT_EDIT_WINDOW_MS,
	ERROR_CODES,
} from "@xolace/backend/shared";
import { startOfDay } from "@/lib/date";
import type { Closed } from "../../chat-model";
import { COPY } from "../../copy";
import { ONE_EMOJI } from "../../emoji/character";
import { itemText, partsText, type TimelineItem } from "../../item-text";
import type { Editable } from "../../outbox/drafts";
import { type Receipt, receiptsIn } from "../../receipts";
import { clockTime, daysAgo } from "../../times";
import type { Counts } from "../counts";
import type { Outgoing } from "../outgoing";
import { type Quote, quoteShown } from "../quote";
import { asOfNow, canSendAgain, reasonText } from "../refusal";
import { type CardRow, cardRow } from "./card-row";

/** What the card of an announcement shows. */
export interface Announcement {
	/** Who reacted is never told, nor known here. */
	counts?: Counts;
	/** Its text, cut where its links are. */
	runs: AnnouncementRun[];
	title?: string;
}

export interface MessageRow {
	/** It wasn't sent, and can still go if they ask. */
	again?: boolean;
	/** From Xolace to everyone: a card, with no bubble. `text` is then all of it, title first. */
	announcement?: Announcement;
	/** One to three emoji and nothing else: drawn large, with no bubble. */
	big: boolean;
	/** The check before delivery blocked it, and why, in the server's words. */
	blocked?: { itemId: TimelineItem["itemId"]; reason: string };
	/** The other person has it, or wrote it, so a reply can quote it. */
	canReply: boolean;
	/** It is the other person's, and no announcement. */
	canReport?: boolean;
	/** Yours, and by the server's clock (`server-clock.ts`) it can be edited until then. */
	editableUntil?: number;
	/** It says something else than when it was sent. */
	edited?: boolean;
	/** Opens its group: the messages one person sent within a few minutes. */
	first: boolean;
	id: string;
	/** The server's id. Absent on one that only this phone has. */
	itemId?: TimelineItem["itemId"];
	kind: "message";
	/** Ends its group, so its bubble has the tail. */
	last: boolean;
	mine: boolean;
	/** Why it wasn't sent, when it is only on this phone. */
	notSent?: string;
	/** Yours, and the other person doesn't have it yet. */
	onItsWay?: keyof typeof COPY.onItsWay;
	/** What the other person still has, where `text` is an edit on its way. */
	original?: string;
	/** It wasn't sent because the chat rests, and still does. */
	pickUp?: boolean;
	/** Higher is further down. */
	place: number;
	/** What it is a reply to. */
	quote?: Quote;
	/** One for each person who reacted. */
	reactions?: TimelineItem["reactions"];
	/** The ticks under it. */
	receipt?: Receipt;
	/** Deleted, or hidden by Xolace: `text` says so in its place. */
	removed?: TimelineItem["removed"];
	text: string;
	time: string;
	/** A change to it that wasn't sent, and why. `text` is still what the other person has. */
	unsentEdit?: { reason: string; text: string };
}

/** My reaction to it. */
export const myReaction = ({ announcement, reactions }: MessageRow) =>
	(announcement?.counts?.shown ?? reactions)?.find((one) => one.mine)?.emoji;

/** What a tap on Edit puts in the field. Nothing for one that only this phone has. */
export const editOf = ({
	blocked,
	itemId,
	original,
	text,
	unsentEdit,
}: MessageRow): Editable | undefined =>
	itemId && {
		itemId,
		original: original ?? text,
		text: unsentEdit?.text ?? text,
		...(!blocked && { theyHaveIt: true }),
	};

export type TimelineRow =
	| { id: string; kind: "day"; label: string }
	/** A timeline event, a card this build doesn't know, or why there is nothing earlier. */
	| { id: string; kind: "note"; text: string }
	| CardRow
	| MessageRow;

const GROUP_GAP_MS = 3 * 60_000;

const BIG = new RegExp(`^${ONE_EMOJI}(?:\\s*${ONE_EMOJI}){0,2}$`, "u");

/** The author's own key first: it is there before the server has the message, and after. */
const rowId = (item: TimelineItem) => item.clientId ?? item.itemId;

function dayLabel(day: Date, now: Date): string {
	const ago = daysAgo(day, now);
	if (ago === 0) {
		return COPY.day.today;
	}
	if (ago === 1) {
		return COPY.day.yesterday;
	}
	return day.toLocaleDateString(undefined, {
		day: "numeric",
		month: "short",
		weekday: "short",
		year: day.getFullYear() === now.getFullYear() ? undefined : "numeric",
	});
}

const dayOf = (item: TimelineItem) => startOfDay(new Date(item.createdAt));

const sameDay = (a: TimelineItem, b: TimelineItem) =>
	dayOf(a).getTime() === dayOf(b).getTime();

interface Entry {
	again?: boolean;
	item: TimelineItem;
	notSent?: string;
	pickUp?: boolean;
	/** Only this phone has it. */
	unsent?: boolean;
}

/**
 * Oldest first: a refused message keeps its place, and one on its way is the newest, with
 * everything that left after it. A private card shares its message's place, and stays after it.
 */
function inOrder(
	items: TimelineItem[],
	outgoing: Outgoing[],
	closed: Closed | undefined
): Entry[] {
	const arrived = new Set(items.map((item) => item.clientId));
	const waiting = outgoing.filter(({ clientId }) => !arrived.has(clientId));
	const entries = waiting.map(({ item, refusal }) => {
		const now = refusal && asOfNow(refusal, closed);
		return {
			again: now && canSendAgain(now),
			item,
			notSent: now && reasonText(now),
			pickUp:
				closed?.canPickUp === true && now?.reason === ERROR_CODES.chatResting,
			unsent: true,
		};
	});
	const leaving = waiting.findIndex(({ refusal }) => !refusal);
	const placed = leaving < 0 ? entries.length : leaving;
	const settled: Entry[] = [
		...items
			.map((item) => ({
				item,
				pickUp:
					closed?.canPickUp === true &&
					item.blocked?.reason === ERROR_CODES.chatResting,
			}))
			.reverse(),
		...entries.slice(0, placed),
	].sort((a, b) => a.item.place - b.item.place);
	return [...settled, ...entries.slice(placed)];
}

/** Of events with nothing between them, only the last still says how the chat stands. */
const folded = (down: Entry[]) =>
	down.filter(
		({ item }, index) =>
			!(item.type === "event" && down[index + 1]?.item.type === "event")
	);

/** What is said of a message that didn't send goes under it, so it ends its group. */
const grouped = (above: Entry | undefined, below: Entry | undefined) =>
	above?.notSent === undefined &&
	above?.item.blocked === undefined &&
	above?.item.edit?.blocked === undefined &&
	saidTogether(above?.item, below?.item);

function onItsWay({ item, notSent, unsent }: Entry, offline: boolean) {
	if (item.edit && !item.edit.blocked) {
		return "sending";
	}
	if (item.state !== "pending" || notSent !== undefined) {
		return;
	}
	return unsent && offline ? "waiting" : "sending";
}

const saidTogether = (
	a: TimelineItem | undefined,
	b: TimelineItem | undefined
) =>
	a?.type === "message" &&
	b?.type === "message" &&
	a.mine === b.mine &&
	b.createdAt - a.createdAt < GROUP_GAP_MS &&
	sameDay(a, b);

/** A card about a message, which can come days after it. The safety tips come by themselves. */
const isAside = (item?: TimelineItem) =>
	item?.type === "card" && item.card?.kind !== "safety_tips";

/** A card goes with the message above it, though it may be given after midnight. */
function opensDay(down: Entry[], index: number): boolean {
	const item = down[index]?.item;
	if (!item || isAside(item)) {
		return false;
	}
	let above = index - 1;
	while (isAside(down[above]?.item)) {
		above -= 1;
	}
	const last = down[above]?.item;
	return !(last && sameDay(last, item));
}

/** One that Xolace has removed is dealt with already. */
const theirsToReport = ({ mine, removed }: TimelineItem) =>
	!mine && removed !== "hidden";

/** One that was taken back is drawn as any message is. */
function announcementOf(item: TimelineItem) {
	const { counts, parts, removed, title } = item;
	const text = partsText(item);
	// Whoever publishes one puts it all in one part, which its links go by.
	const [only] = parts;
	const facets =
		parts.length === 1 && only?.type === "text" ? only.facets : undefined;
	return removed
		? undefined
		: {
				card: { counts, runs: announcementRuns(text, facets ?? []), title },
				text: title ? `${title}\n\n${text}` : text,
			};
}

/** Its author reads the new words of an edit at once, with a clock, as they do a new message. */
function wordsOf(item: TimelineItem, otherName: string) {
	const said = itemText(item, otherName);
	return item.edit && !item.edit.blocked
		? { original: said, text: item.edit.text }
		: { text: said };
}

/** `items` newest first, as the server pages them; the rows read down, oldest first. */
export function timelineRows({
	announcements = false,
	closed,
	earlier,
	hasNewer,
	items,
	now,
	offline,
	otherName,
	outgoing,
	theirReadOrdinal,
}: {
	/** These are what Xolace tells everyone. */
	announcements?: boolean;
	/** Why they can't write here, when they can't. */
	closed: Closed | undefined;
	/** Why there are no messages above these. */
	earlier?: string;
	/** There are newer ones than `items`, so the last of yours here isn't your last. */
	hasNewer: boolean;
	items: TimelineItem[];
	now: Date;
	offline: boolean;
	otherName: string;
	outgoing: Outgoing[];
	/** How far the other person has read, when receipts tell. */
	theirReadOrdinal?: number;
}): TimelineRow[] {
	// An edit on its way stands in for the blocked message, which goes once the server has it.
	const edited = new Set(
		outgoing.map(({ refusal, replaces }) => (refusal ? undefined : replaces))
	);
	const down = folded(
		inOrder(
			items.filter(({ itemId }) => !edited.has(itemId)),
			outgoing,
			closed
		)
	);
	const receiptFor = receiptsIn(hasNewer ? [] : items, theirReadOrdinal);
	const rows = down.flatMap((entry, index): TimelineRow[] => {
		const { item, notSent } = entry;
		const before = down[index - 1];
		const { edit } = item;
		const { original, text } = wordsOf(item, otherName);
		const announced = announcements ? announcementOf(item) : undefined;
		const theyHaveIt = item.state === "released" && !item.removed;
		const row: TimelineRow =
			item.type === "message"
				? {
						again: entry.again,
						announcement: announced?.card,
						big: !announced && BIG.test(text.trim()),
						blocked: item.blocked && {
							itemId: item.itemId,
							reason: item.blocked.text,
						},
						canReply: theyHaveIt,
						canReport: !announcements && theirsToReport(item),
						// A little early for one the check held, whose time starts as it is let go.
						editableUntil:
							item.mine && theyHaveIt
								? item.createdAt + CHAT_EDIT_WINDOW_MS
								: undefined,
						edited: item.edited,
						first: !grouped(before, entry),
						id: rowId(item),
						itemId: entry.unsent ? undefined : item.itemId,
						kind: "message",
						last: !grouped(entry, down[index + 1]),
						mine: item.mine,
						notSent,
						onItsWay: onItsWay(entry, offline),
						original,
						pickUp: entry.pickUp,
						place: item.place,
						quote: quoteShown(item.quote, otherName),
						reactions: item.reactions,
						receipt: receiptFor(item),
						removed: item.removed,
						text: announced?.text ?? text,
						time: clockTime(item.createdAt),
						unsentEdit: edit?.blocked && {
							reason: edit.blocked.text,
							text: edit.text,
						},
					}
				: (cardRow(item, closed) ?? { id: item.itemId, kind: "note", text });
		if (!opensDay(down, index)) {
			return [row];
		}
		return [
			{
				// Named for the row it opens, not its day: a heading that moved up as an older page
				// came would take the list with it, and a day can show twice.
				id: `day-${row.id}`,
				kind: "day",
				label: dayLabel(dayOf(item), now),
			},
			row,
		];
	});
	// Its words are its id: as one gives way to the other, older messages came between them.
	return earlier
		? [{ id: earlier, kind: "note", text: earlier }, ...rows]
		: rows;
}
