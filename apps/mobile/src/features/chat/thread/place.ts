import type { ServerItem, TimelineItem } from "../item-text";

/** Room between two places, for a message the server doesn't have. */
export const STEP = 1 / 1024;

/**
 * Gives each item its place in the thread, from `items` newest first as the server pages them.
 * The server gives no number: one that skips would tell of a message that was blocked. So the
 * order is the page's, and the place is the time it was written, which stays the same as older
 * pages load. A private card, which can come much later, has its message's.
 */
export function placed(items: ServerItem[]): TimelineItem[] {
	let place = 0;
	return items
		.toReversed()
		.map((item) => {
			if (item.type !== "card" || place === 0) {
				place = Math.max(place + STEP, item.createdAt);
			}
			return { ...item, place };
		})
		.reverse();
}
