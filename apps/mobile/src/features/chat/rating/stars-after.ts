const MOST = 5;

/** The stars after a screen reader's swipe up or down. Undefined where it changes nothing. */
export function starsAfter(
	action: string,
	stars: number | undefined
): number | undefined {
	if (action === "increment") {
		return Math.min(MOST, (stars ?? 0) + 1);
	}
	return action === "decrement" && stars !== undefined
		? Math.max(1, stars - 1)
		: undefined;
}
