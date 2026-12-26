import { startOfDay } from "@/lib/date";
import { COPY } from "../../copy";
import { itemText, type TimelineItem } from "../../item-text";
import { type Receipt, receiptsIn } from "../../receipts";
import type { Outgoing } from "../outgoing";
import { canSendAgain, reasonText } from "../refusal";
import { type CardRow, cardRow } from "./card-row";

export interface MessageRow {
	/** It wasn't sent, and can still go if they ask. */
	again?: boolean;
	/** One to three emoji and nothing else: drawn large, with no bubble. */
	big: boolean;
	/** The check before delivery blocked it, and why, in the server's words. */
	blocked?: { itemId: TimelineItem["itemId"]; reason: string };
	/** Opens its group: the messages one person sent within a few minutes. */
	first: boolean;
	id: string;
	kind: "message";
	/** Ends its group, so its bubble has the tail. */
	last: boolean;
	mine: boolean;
	/** Why it wasn't sent, when it is only on this phone. */
	notSent?: string;
	/** Yours, and the other person doesn't have it yet. */
	onItsWay?: keyof typeof COPY.onItsWay;
	/** Higher is further down. */
	place: number;
	/** The ticks under it. */
	receipt?: Receipt;
	text: string;
	time: string;
}

export type TimelineRow =
	| { id: string; kind: "day"; label: string }
	/** A timeline event, or a card this build doesn't know. */
	| { id: string; kind: "note"; text: string }
	| CardRow
	| MessageRow;

const GROUP_GAP_MS = 3 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** A flag, a keycap, or an emoji with its skin tone, tag and joined parts. */
const PICTURE =
	"(?:\\p{Emoji_Modifier_Base}\\p{Emoji_Modifier}|\\p{Emoji}\\uFE0F|\\p{Emoji_Presentation})";
const EMOJI = `(?:\\p{RI}{2}|[0-9#*]\\uFE0F?\\u20E3|${PICTURE}[\\u{E0020}-\\u{E007F}]*(?:\\u200D(?:${PICTURE}|\\p{Emoji}))*)`;
const BIG = new RegExp(`^${EMOJI}(?:\\s*${EMOJI}){0,2}$`, "u");

/** The author's own key first: it is there before the server has the message, and after. */
const rowId = (item: TimelineItem) => item.clientId ?? item.itemId;

function dayLabel(day: Date, now: Date): string {
	// Rounded, since a day the clocks change is an hour short or long.
	const ago = Math.round((startOfDay(now).getTime() - day.getTime()) / DAY_MS);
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

const clockTime = (time: number) =>
	new Date(time).toLocaleTimeString(undefined, {
		hour: "numeric",
		minute: "2-digit",
	});

const dayOf = (item: TimelineItem) => startOfDay(new Date(item.createdAt));

const sameDay = (a: TimelineItem, b: TimelineItem) =>
	dayOf(a).getTime() === dayOf(b).getTime();

interface Entry {
	again?: boolean;
	item: TimelineItem;
	notSent?: string;
	/** Only this phone has it. */
	unsent?: boolean;
}

/**
 * Oldest first: a refused message keeps its place, and one on its way is the newest, with
 * everything that left after it. A private card shares its message's place, and stays after it.
 */
function inOrder(items: TimelineItem[], outgoing: Outgoing[]): Entry[] {
	const arrived = new Set(items.map((item) => item.clientId));
	const waiting = outgoing.filter(({ clientId }) => !arrived.has(clientId));
	const entries = waiting.map(({ item, refusal }) => ({
		again: refusal && canSendAgain(refusal),
		item,
		notSent: refusal && reasonText(refusal),
		unsent: true,
	}));
	const leaving = waiting.findIndex(({ refusal }) => !refusal);
	const placed = leaving < 0 ? entries.length : leaving;
	const settled: Entry[] = [
		...items.map((item) => ({ item })).reverse(),
		...entries.slice(0, placed),
	].sort((a, b) => a.item.place - b.item.place);
	return [...settled, ...entries.slice(placed)];
}

/** What is said of a message that didn't send goes under it, so it ends its group. */
const grouped = (above: Entry | undefined, below: Entry | undefined) =>
	above?.notSent === undefined &&
	above?.item.blocked === undefined &&
	saidTogether(above?.item, below?.item);

function onItsWay({ item, notSent, unsent }: Entry, offline: boolean) {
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

/** A card goes with the message above it, though it may be given after midnight. */
function opensDay(down: Entry[], index: number): boolean {
	const item = down[index]?.item;
	if (!item || item.type === "card") {
		return false;
	}
	let above = index - 1;
	while (down[above]?.item.type === "card") {
		above -= 1;
	}
	const last = down[above]?.item;
	return !(last && sameDay(last, item));
}

/** `items` newest first, as the server pages them; the rows read down, oldest first. */
export function timelineRows({
	items,
	now,
	offline,
	otherName,
	outgoing,
	theirReadOrdinal,
}: {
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
	const down = inOrder(
		items.filter(({ itemId }) => !edited.has(itemId)),
		outgoing
	);
	const receiptFor = receiptsIn(items, theirReadOrdinal);
	return down.flatMap((entry, index) => {
		const { item, notSent } = entry;
		const before = down[index - 1];
		const text = itemText(item, otherName);
		const row: TimelineRow =
			item.type === "message"
				? {
						again: entry.again,
						big: BIG.test(text.trim()),
						blocked: item.blocked && {
							itemId: item.itemId,
							reason: item.blocked.text,
						},
						first: !grouped(before, entry),
						id: rowId(item),
						kind: "message",
						last: !grouped(entry, down[index + 1]),
						mine: item.mine,
						notSent,
						onItsWay: onItsWay(entry, offline),
						place: item.place,
						receipt: receiptFor(item),
						text,
						time: clockTime(item.createdAt),
					}
				: (cardRow(item) ?? { id: item.itemId, kind: "note", text });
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
}
