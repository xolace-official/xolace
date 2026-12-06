/**
 * "Your pieces" as far as it has loaded, given how many cards it should
 * hold (`wanted`). Failed and refused cards are dropped from a page on the
 * server, so a page can come back short or empty with more behind it: the
 * list is `short` until it holds what was wanted or runs out, and an empty
 * one is still loading until it has run out.
 */
export function listedSoFar<T>(
	status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted",
	cards: readonly T[],
	wanted: number
) {
	const short = status === "CanLoadMore" && cards.length < wanted;
	return {
		canLoadMore: status === "CanLoadMore" && !short,
		loadingMore: cards.length > 0 && (short || status === "LoadingMore"),
		pieces: cards.length === 0 && status !== "Exhausted" ? undefined : cards,
		short,
	};
}

/** How near its end, in screens, "Your pieces" asks for older pieces. */
const LOAD_AHEAD = 0.5;

/**
 * Whether a scrolling list is near its end, a list too short to scroll
 * included; never before it has been measured.
 */
export const nearEnd = (at: {
	content: number;
	offset: number;
	viewport: number;
}): boolean =>
	at.viewport > 0 &&
	at.content - (at.offset + at.viewport) <= at.viewport * LOAD_AHEAD;
