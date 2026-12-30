import { toast } from "@/components/shared/toast";
import { KEPT, keepWordsOf } from "@/lib/kept-words";
import { closeBoxes } from "@/lib/open-boxes";
import type { SheetToClose } from "@/lib/sheets-on-tap";

type Pop = SheetToClose & { payload: { count: 1 }; type: "POP" };

/**
 * Closes what is over the app for the screen a tapped notification opens right after. Each sheet by
 * its key, so one that is gone by now closes nothing else. The lowest first: expo-router sends each
 * from the stack in front, and drops the rest once a sheet with a stack of its own has gone.
 */
export function makeWay(
	closes: readonly SheetToClose[],
	dispatch: (action: Pop) => void
): void {
	closeBoxes();
	const kept = keepWordsOf(closes.map(({ source }) => source));
	for (const sheet of [...closes].reverse()) {
		dispatch({ ...sheet, payload: { count: 1 }, type: "POP" });
	}
	if (kept) {
		toast(KEPT.title, { description: KEPT.body });
	}
}
