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
	/** The oldest message loaded so far: a card from before it came with older messages. */
	const loadedFrom = useRef(Number.POSITIVE_INFINITY);
	/** Messages and cards already told of, so a later update doesn't tell of them again. */
	const told = useRef(new Set<string>());
	// biome-ignore lint/plugin/no-unreasoned-effect: a haptic and an announcement when the server settles a message.
	useEffect(() => {
		// Settled fast, a message is never seen pending: only leaving, then sent or blocked.
		// It can still be leaving once it is settled, until the send itself is answered.
		const leaving = outgoing.filter(
			({ clientId }) => !told.current.has(clientId)
		);
		for (const { clientId } of leaving) {
			checking.current.add(clientId);
		}
		for (const { blocked, clientId, itemId, mine, state } of items ?? []) {
			const key = clientId ?? itemId;
			if (mine && state === "pending") {
				checking.current.add(key);
			} else if (checking.current.delete(key)) {
				told.current.add(key);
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
		const from = loadedFrom.current;
		loadedFrom.current = items?.at(-1)?.seq ?? from;
		let arrived = false;
		for (const item of items ?? []) {
			if (item.card && !told.current.has(item.itemId)) {
				const wasThere = item.seq < from;
				if (wasThere || !isBesidePending(item, items)) {
					told.current.add(item.itemId);
					arrived = arrived || !wasThere;
				}
			}
		}
		if (arrived) {
			announce(COPY.card.arrived, { queue: true });
		}
	}, [items]);
}

/** Whether a card's message is still being checked, so its block may yet be said. */
const isBesidePending = ({ seq }: TimelineItem, items: TimelineItem[] = []) =>
	items.some((item) => item.seq === seq && item.state === "pending");
