/** What the Give screen knows of its own layout once it's drawn. */
export type GivenLayout = {
	/** Where "Gifts you've given" starts in the scroll content. */
	sectionY: number;
	/** The header drawn over the content's top (iOS); 0 where content starts below it. */
	headerHeight: number;
	contentHeight: number;
	viewportHeight: number;
};

/**
 * Where to scroll so "Gifts you've given" starts just under the header, for a
 * tap on "Your gift was claimed" (#1032). `"end"` when the section sits too
 * near the bottom to reach the top: the screen scrolls as far as it goes
 * instead of past its end.
 */
export function givenScroll(layout: GivenLayout): { y: number } | "end" {
	const y = Math.max(0, layout.sectionY - layout.headerHeight);
	return y >= layout.contentHeight - layout.viewportHeight ? "end" : { y };
}
