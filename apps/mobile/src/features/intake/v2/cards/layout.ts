import type { EdgeInsets } from "react-native-safe-area-context";

export const DECK_SIZE = 4;

const MARGIN = 20;
const MAX_WIDTH = 440;
const MAX_HEIGHT = 600;
/** Room under the top card for the two that peek out from behind it. */
export const PEEK = 50;
const MIN_FOOT = 12;
const TOP_TO_CARD = 159;
const TIGHT_TOP_TO_CARD = 112;
const ROOMY_HEIGHT = 500;
const TYPING_TOP = 123;
const TIGHT_TYPING_TOP = 92;
const TYPING_HEIGHT = 322;
/** Under this the typing card moves up over Flux, as far as the back button, to fit two lines. */
export const TYPING_MIN_HEIGHT = 240;
export const TYPING_LIFT = 38;
export const SORTING_SCALE = 0.6;

const PILLS = 5;
const PILL_MIN = 44;
const PILL_MAX = 58;
/** A card's height without its pills: padding, a two-line heading, its note, gaps and button. */
const AROUND_PILLS = 249;

/** Far enough on a phone to go at the pace the deck was timed for. */
const GONE_X = -560;
/** Room for a dealt card's shadow. */
const GONE_SPARE = 60;

export const FLUX_BASE = 200;

export interface Spot {
	size: number;
	top: number;
}

export type FluxPlace = "ask" | "open" | "typing" | "sorting" | "name";

export interface IntakeLayout {
	card: { height: number; left: number; top: number; width: number };
	flux: Record<FluxPlace, Spot>;
	/** Where a dealt card ends up, clear of the screen's left edge. */
	goneX: number;
	pill: number;
	/** Top of the lines under the small deck while it shuffles. */
	sortingWords: number;
	/** A short screen, where a card has no room to spare. */
	tight: boolean;
	/** The short card above the keyboard. */
	typing: { height: number; top: number };
}

/** Where the card and Flux sit at each step, from the screen alone, so they can travel between. */
export function intakeLayout(
	screen: { height: number; width: number },
	insets: Pick<EdgeInsets, "bottom" | "top">
): IntakeLayout {
	const bottom = screen.height - Math.max(insets.bottom, MIN_FOOT) - PEEK;
	const tight = bottom - (insets.top + TOP_TO_CARD) < ROOMY_HEIGHT;
	const highest = insets.top + (tight ? TIGHT_TOP_TO_CARD : TOP_TO_CARD);
	const height = Math.min(bottom - highest, MAX_HEIGHT);
	const top = bottom - height;
	const width = Math.min(screen.width - MARGIN * 2, MAX_WIDTH);
	const left = (screen.width - width) / 2;
	const middle = top + height / 2;
	const smallTop = middle - (height * SORTING_SCALE) / 2;
	const typingTop = insets.top + (tight ? TIGHT_TYPING_TOP : TYPING_TOP);

	return {
		card: { height, left, top, width },
		flux: {
			ask: { size: tight ? 140 : 200, top: insets.top + (tight ? 16 : 41) },
			name: { size: tight ? 84 : 110, top: insets.top + (tight ? 56 : 103) },
			open: tight ? { size: 96, top: top - 76 } : { size: 142, top: top - 114 },
			sorting: { size: 104, top: smallTop - 81 },
			typing: tight
				? { size: 84, top: typingTop - 67 }
				: { size: 120, top: typingTop - 96 },
		},
		goneX: Math.min(GONE_X, -(left + width + GONE_SPARE)),
		pill: Math.round(
			Math.min(PILL_MAX, Math.max(PILL_MIN, (height - AROUND_PILLS) / PILLS))
		),
		sortingWords: middle + (height * SORTING_SCALE) / 2 + PEEK,
		tight,
		typing: { height: TYPING_HEIGHT, top: typingTop },
	};
}
