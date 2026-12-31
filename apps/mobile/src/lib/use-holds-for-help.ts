import { useIsFocused } from "expo-router/react-navigation";
import { useEffect } from "react";
import { holdForHelp } from "@/lib/announce";
import { addHelp } from "@/lib/open-help";

/** While crisis help is in front of them, what comes late isn't read out over it. */
export function useHoldsLateLines(inFront: boolean): void {
	// biome-ignore lint/plugin/no-unreasoned-effect: holds the screen reader's late lines (`announceAfterHelp`) while help is in front.
	useEffect(() => (inFront ? holdForHelp() : undefined), [inFront]);
}

/** The same for help in a route: not while another screen is over it. */
export function useHoldsLateLinesInFront(shown: boolean): void {
	useHoldsLateLines(useIsFocused() && shown);
}

/**
 * For crisis help drawn inside a page, which has no route of its own. While it is open, a tapped
 * notification opens its screen over the page and never takes the page away (#1420), and late
 * lines wait.
 */
export function useHoldsForHelp(shown: boolean): void {
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the notification tap (module store) of this help while it is open.
	useEffect(() => (shown ? addHelp() : undefined), [shown]);
	useHoldsLateLinesInFront(shown);
}
