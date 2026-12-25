import { useEffect, useRef } from "react";
import { announce } from "@/lib/announce";
import { tap } from "@/lib/haptics";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import type { Outgoing } from "./outgoing";

/**
 * Tells you how the check before delivery went for a message you watched being sent: a tick
 * once the other person has it, or, to a screen reader, that it was blocked and why.
 */
export function useOutcomes(
	items: TimelineItem[] | undefined,
	outgoing: Outgoing[]
) {
	const checking = useRef(new Set<string>());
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
}
