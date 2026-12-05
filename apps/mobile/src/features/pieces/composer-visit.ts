import {
	type ComposerEntry,
	trackComposerLeft,
	trackComposerOpened,
} from "@/lib/piece-analytics";

type Capture = Parameters<typeof trackComposerOpened>[0];

/**
 * One visit to the composer (#1011), from `piece_composer_opened` until a
 * piece starts or the maker leaves (`piece_composer_left`). Make again and
 * "Use these words" start a new visit with their own entry: in place when
 * the composer is up, else the next time it opens. Module state, as the
 * composer is one screen at a time.
 */
type Visit = { entry: ComposerEntry; shortShown: boolean; started: boolean };

let open = 0;
let pending: ComposerEntry | null = null;
let visit: Visit | null = null;

function startVisit(posthog: Capture, entry: ComposerEntry) {
	visit = { entry, shortShown: false, started: false };
	trackComposerOpened(posthog, entry);
}

/** The composer opened: Make again's or "Use these words"' entry, else its own. */
export function enterComposer(posthog: Capture, entry: ComposerEntry) {
	open += 1;
	startVisit(posthog, pending ?? entry);
	pending = null;
}

/** The composer closed: a visit that started no piece was left. */
export function leaveComposer(posthog: Capture, hadWords: boolean) {
	open = Math.max(0, open - 1);
	if (visit && !visit.started) {
		trackComposerLeft(posthog, hadWords);
	}
	visit = null;
}

/** Make again or "Use these words" put words in: a new visit with that entry. */
export function restartVisit(posthog: Capture, entry: ComposerEntry) {
	if (open > 0) {
		startVisit(posthog, entry);
	} else {
		pending = entry;
	}
}

/** A piece started from this visit: leaving it isn't leaving without one. */
export function visitStarted() {
	if (visit) {
		visit.started = true;
	}
}

/**
 * The visit's entry the first time it is short of credits, else null:
 * `piece_short_shown` goes once a visit.
 */
export function firstShort(): ComposerEntry | null {
	if (!visit || visit.shortShown) {
		return null;
	}
	visit.shortShown = true;
	return visit.entry;
}
