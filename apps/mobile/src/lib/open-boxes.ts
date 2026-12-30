import { useEffect, useEffectEvent } from "react";

/** How to close each box that is open inside a screen: a question, a menu, legal text. */
const boxes = new Set<() => void>();

export function addBox(close: () => void): () => void {
	boxes.add(close);
	return () => boxes.delete(close);
}

/**
 * For a box drawn over a screen that is no route of its own: a tapped notification closes it, as
 * Cancel does, or its screen opens behind it. Never for one that shows crisis help (`open-help.ts`).
 */
export function useClosesOnTap(open: boolean, close: () => void): void {
	const cancel = useEffectEvent(close);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the notification tap (module store) of this box while it is open.
	useEffect(() => (open ? addBox(() => cancel()) : undefined), [open]);
}

export function closeBoxes(): void {
	for (const close of [...boxes]) {
		close();
	}
}
