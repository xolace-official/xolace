import { useEffect, useRef } from "react";
import { announce } from "@/lib/announce";
import { tap } from "@/lib/haptics";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import type { Outgoing } from "./outgoing";

/**
 * Tells you how the check before delivery went for a message you watched being sent: a tick
 * once the other person has it, or, to a screen reader, that it was blocked and why. Then
 * tells a screen reader of a card from Xolace that came while the thread was open.
 */
export function useOutcomes(
	items: TimelineItem[] | undefined,
	outgoing: Outgoing[]
) {
	const checking = useRef(new Set<string>());
	/** When the newest item there as the thread opened was written. */
	const openedAt = useRef<number | null>(null);
	const told = useRef(new Set<string>());
	// biome-ignore lint/plugin/no-unreasoned-effect: a haptic and an announcement when the server settles a message.
	useEffect(() => {
		// Settled fast, a message is never seen pending: only leaving, then sent or blocked.
		for (const { clientId } of outgoing) {
			checking.current.add(clientId);
		}
		for (const { blocked, clientId, itemId, mine, state } of items ?? []) {
			const key = clientId ?? itemId;
			if (mine && state === "pending") {
				checking.current.add(key);
			} else if (checking.current.delete(key)) {
				if (blocked) {
					announce(COPY.blocked.spoken(blocked.text));
				} else {
					tap();
				}
			}
		}
	}, [items, outgoing]);
	// biome-ignore lint/plugin/no-unreasoned-effect: an announcement when a card arrives, in its own effect after the one above so a block is said first.
	useEffect(() => {
		const newest = items?.[0];
		if (!(items && newest)) {
			return;
		}
		openedAt.current = openedAt.current ?? newest.createdAt;
		const cards = cardsSince(items, openedAt.current).filter(
			({ itemId }) => !told.current.has(itemId)
		);
		if (cards.length > 0) {
			announce(COPY.card.arrived, { queue: true });
		}
		for (const { itemId } of cards) {
			told.current.add(itemId);
		}
	}, [items]);
}

/** Cards that came after `openedAt`, but for one whose message is still being checked. */
const cardsSince = (items: TimelineItem[], openedAt: number) =>
	items.filter(
		({ card, createdAt, seq }) =>
			card &&
			createdAt > openedAt &&
			!items.some((item) => item.seq === seq && item.state === "pending")
	);
