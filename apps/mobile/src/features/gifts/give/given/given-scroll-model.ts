/** What the Give screen knows of its own layout once it's drawn. */
export interface GivenLayout {
	/** The room iOS leaves under the content (the home indicator); 0 on Android. */
	bottomInset: number;
	contentHeight: number;
	/** The header drawn over the content's top (iOS); 0 where content starts below it. */
	headerHeight: number;
	/** Where "Gifts you've given" starts in the scroll content. */
	sectionY: number;
	viewportHeight: number;
}

/**
 * The offset that puts "Gifts you've given" just under the header, for a tap
 * on "Your gift was claimed" (#1032). A section too near the bottom to reach
 * the top stops at the end instead of past it. React Native's own clamp
 * leaves out the room iOS adds under the content, so the screen clamps here.
 */
export function givenScrollY(layout: GivenLayout): number {
	const end = layout.contentHeight + layout.bottomInset - layout.viewportHeight;
	return Math.max(0, Math.min(layout.sectionY - layout.headerHeight, end));
}
