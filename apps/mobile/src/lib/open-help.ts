import { useEffect } from "react";

/** The crisis help open inside a page: "I hear you", and the like. */
const open = new Set<symbol>();

export function addHelp(): () => void {
	const help = Symbol("help");
	open.add(help);
	return () => {
		open.delete(help);
	};
}

export const isHelpOpen = (): boolean => open.size > 0;

/**
 * For crisis help drawn inside a page, which has no route of its own: while it is open, a tapped
 * notification opens its screen over the page and never takes the page away (#1420).
 */
export function useHoldsForHelp(shown: boolean): void {
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the notification tap (module store) of this help while it is open.
	useEffect(() => (shown ? addHelp() : undefined), [shown]);
}
