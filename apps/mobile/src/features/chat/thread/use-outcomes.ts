import { useEffect, useRef } from "react";
import { announce } from "@/lib/announce";
import { tap } from "@/lib/haptics";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";

/**
 * Tells you how the check before delivery went for a message you watched being sent: a tick
 * once the other person has it, or, to a screen reader, that it was blocked and why.
 */
export function useOutcomes(items: TimelineItem[] | undefined) {
	const checking = useRef(new Set<string>());
	// biome-ignore lint/plugin/no-unreasoned-effect: a haptic and an announcement when the server settles a message.
	useEffect(() => {
		for (const { blocked, itemId, mine, state } of items ?? []) {
			if (mine && state === "pending") {
				checking.current.add(itemId);
			} else if (checking.current.delete(itemId)) {
				if (blocked) {
					announce(COPY.blocked.spoken(blocked.text));
				} else {
					tap();
				}
			}
		}
	}, [items]);
}
