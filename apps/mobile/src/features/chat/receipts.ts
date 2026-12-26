import type { ServerItem, TimelineItem } from "./item-text";

/** One tick, or two once a read receipt says the other person has read it. */
export type Receipt = "read" | "sent";

/** Undefined for theirs, and for one of yours that they don't have: being checked, blocked, or taken back. */
export function receiptOf(
	{ mine, ordinal, removed, type }: ServerItem,
	read: boolean
): Receipt | undefined {
	if (!mine || removed || type !== "message" || ordinal === undefined) {
		return;
	}
	return read ? "read" : "sent";
}

/**
 * The two messages that show ticks: the last of yours they read, and the last they haven't.
 * Read goes by `ordinal`, the order messages were let through, which is not always the order
 * they were written in. `items` newest first.
 */
export function receiptsIn(
	items: TimelineItem[],
	theirReadOrdinal = 0
): (item: TimelineItem) => Receipt | undefined {
	const of = (item: TimelineItem) =>
		receiptOf(item, (item.ordinal ?? 0) <= theirReadOrdinal);
	const shown = [
		items.find((item) => of(item) === "read"),
		items.find((item) => of(item) === "sent"),
	];
	return (item) => (shown.includes(item) ? of(item) : undefined);
}
