/** Where the long-press menu goes, and what a finger that slides over it is on. */

export interface Box {
	height: number;
	width: number;
	x: number;
	y: number;
}

/** The six in the strip, in the order they stand. The smiley comes after them. */
export const SIX = ["❤️", "👍", "😂", "😮", "😢", "🙏"] as const;

/** The six, with my reaction in the last one's place when it is another: a tap takes it off. */
export const sixWith = (mine?: string): string[] =>
	!mine || SIX.some((emoji) => emoji === mine)
		? [...SIX]
		: [...SIX.slice(0, -1), mine];

/** Something in the menu: an emoji or the smiley in the strip, or a row of the panel. */
export interface Spot {
	index: number;
	zone: "panel" | "strip";
}

export interface Asked {
	/** How many rows the panel has. */
	actions: number;
	/** The first of the rows that sit apart, under a divider. */
	apart?: number;
	/** What the keyboard or the home indicator covers. */
	bottom: number;
	/** The bubble that is held, on the screen. */
	frame: Box;
	mine: boolean;
	/** Some of it can't be done now, which a line over the menu says. */
	note: boolean;
	/** How wide its rows are, where the screen has the room. */
	panelTakes: number;
	/** The emoji grid is in the panel's place. */
	picking: boolean;
	/** There is a strip. */
	reacts: boolean;
	rowHeight: number;
	screen: { height: number; width: number };
	/** What the status bar covers. */
	top: number;
}

export interface MenuLayout {
	apart?: number;
	bubble: Box;
	/** How wide each of the six is. */
	cell: number;
	/** Where the line goes that says what can't be done now. */
	note?: Box;
	panel: Box;
	rowHeight: number;
	/** The panel's rows can be picked. */
	rows: number;
	strip?: Box;
	/** The strip can be picked from. */
	stripTakes: boolean;
}

export const STRIP_HEIGHT = 52;
export const STRIP_PAD = 6;
/** Between the six and the smiley, a circle as tall as they are. */
export const SMILEY_GAP = 8;
export const PANEL_PAD = 6;
const NOTE_HEIGHT = 20;
/** Of the divider, with the space around it. */
export const DIVIDER = 13;
/** The emoji grid's, over the composer too. */
export const GRID = { height: 280, width: 300 };
/** Between the strip, the bubble and the panel. */
const GAP = 10;
/** Between the note and a bubble with no strip over it. */
const NOTE_GAP = 4;
/** From the edges of the screen. */
const MARGIN = 12;
const CELL = 44;
/** The least of a tall message that stays in sight. */
const LEAST = 40;
/** How far off something a finger can be and still be on it. */
const SLOP = 9;

export function menuLayout({
	actions,
	apart,
	bottom,
	frame,
	mine,
	note,
	panelTakes,
	picking,
	reacts,
	rowHeight,
	screen,
	top,
}: Asked): MenuLayout {
	const ceiling = top + MARGIN + (note ? NOTE_HEIGHT : 0);
	const floor = screen.height - bottom - MARGIN;
	const above = reacts ? STRIP_HEIGHT + GAP : 0;
	const room = floor - ceiling - above - GAP;
	const rowsHeight = actions * rowHeight + (apart === undefined ? 0 : DIVIDER);
	// The rows scroll in what there is for them, as the grid does.
	const panelHeight = Math.min(
		picking ? GRID.height : rowsHeight + PANEL_PAD * 2,
		room - Math.min(LEAST, frame.height)
	);
	const height = Math.min(frame.height, room - panelHeight);
	const lowest = floor - panelHeight - GAP - height;
	const y = Math.max(ceiling + above, Math.min(frame.y, lowest));

	const widest = screen.width - MARGIN * 2;
	const beside = STRIP_PAD * 2 + SMILEY_GAP + STRIP_HEIGHT;
	const cell = Math.min(CELL, (widest - beside) / SIX.length);
	/** In line with the bubble, on its side. */
	const across = (width: number) => {
		const x = mine ? frame.x + frame.width - width : frame.x;
		return Math.max(MARGIN, Math.min(x, screen.width - MARGIN - width));
	};
	const stripWidth = cell * SIX.length + beside;
	const panelWidth = Math.min(widest, picking ? GRID.width : panelTakes);
	const panelX = across(panelWidth);
	const strip = reacts
		? {
				height: STRIP_HEIGHT,
				width: stripWidth,
				x: across(stripWidth),
				y: y - GAP - STRIP_HEIGHT,
			}
		: undefined;
	const under = strip ?? { width: panelWidth, x: panelX, y: y - NOTE_GAP };
	return {
		apart,
		bubble: { ...frame, height, y },
		cell,
		note: note
			? {
					height: NOTE_HEIGHT,
					width: under.width,
					x: under.x,
					y: under.y - NOTE_HEIGHT,
				}
			: undefined,
		panel: {
			height: panelHeight,
			width: panelWidth,
			x: panelX,
			y: y + height + GAP,
		},
		rowHeight,
		rows: picking ? 0 : actions,
		strip,
		stripTakes: reacts && !note,
	};
}

/** Where the bubble is in what `aroundBubble` gives. */
export const BUBBLE_TOP = NOTE_HEIGHT + STRIP_HEIGHT + GAP;

/**
 * The same menu with its bubble always at `BUBBLE_TOP`, so that a new layout moves nothing by
 * itself: what holds it moves instead, on the UI thread.
 */
export function aroundBubble(layout: MenuLayout): MenuLayout {
	const put = (box: Box) => ({
		...box,
		y: box.y - layout.bubble.y + BUBBLE_TOP,
	});
	return {
		...layout,
		bubble: put(layout.bubble),
		note: layout.note && put(layout.note),
		panel: put(layout.panel),
		strip: layout.strip && put(layout.strip),
	};
}

function isIn(box: Box, x: number, y: number) {
	"worklet";
	return (
		x >= box.x - SLOP &&
		x <= box.x + box.width + SLOP &&
		y >= box.y - SLOP &&
		y <= box.y + box.height + SLOP
	);
}

function nth(along: number, size: number, count: number) {
	"worklet";
	return Math.max(0, Math.min(count - 1, Math.floor(along / size)));
}

/** Which row of the panel is this far down it. None on the divider, or on one mostly cut off. */
function rowAt(
	along: number,
	{ apart = Number.POSITIVE_INFINITY, panel, rowHeight, rows }: MenuLayout
) {
	"worklet";
	const divider = apart * rowHeight;
	const past = along < divider ? 0 : DIVIDER;
	if (past > 0 && along < divider + DIVIDER) {
		return;
	}
	const row = nth(along - past, rowHeight, rows);
	const middle = PANEL_PAD + past + (row + 0.5) * rowHeight;
	return middle <= panel.height ? row : undefined;
}

/** What a finger here is on, if anything. */
export function spotAt(layout: MenuLayout, x: number, y: number): Spot | null {
	"worklet";
	const { cell, panel, rows, strip, stripTakes } = layout;
	if (strip && isIn(strip, x, y)) {
		if (!stripTakes) {
			return null;
		}
		const smiley = strip.x + strip.width - STRIP_HEIGHT - SMILEY_GAP / 2;
		const index =
			x >= smiley ? SIX.length : nth(x - strip.x - STRIP_PAD, cell, SIX.length);
		return { index, zone: "strip" };
	}
	if (rows === 0 || !isIn(panel, x, y)) {
		return null;
	}
	const index = rowAt(y - panel.y - PANEL_PAD, layout);
	return index === undefined ? null : { index, zone: "panel" };
}

/** `spotAt` for a menu from `aroundBubble`, whose bubble is at `top` on the screen for now. */
export function spotOnMoving(
	menu: MenuLayout,
	top: number,
	x: number,
	y: number
): Spot | null {
	"worklet";
	return spotAt(menu, x, y - top + BUBBLE_TOP);
}

export function sameSpot(one: Spot | null, other: Spot | null): boolean {
	"worklet";
	return one?.zone === other?.zone && one?.index === other?.index;
}
