import type { ComposerEntry } from "@/lib/piece-analytics";

/**
 * One visit to the composer (#1011), from `piece_composer_opened` until a
 * piece starts or the maker leaves (`piece_composer_left`). Make again and
 * "Use these words" start a new visit with their own entry: in place when
 * the composer is up, else the next time it opens. Module state, as the
 * composer is one screen at a time. It sends nothing: each function says
 * what its data hook should track.
 */
interface Visit {
	entry: ComposerEntry;
	shortShown: boolean;
	started: boolean;
}

let open = 0;
let pending: ComposerEntry | null = null;
let visit: Visit | null = null;

function startVisit(entry: ComposerEntry): ComposerEntry {
	visit = { entry, shortShown: false, started: false };
	return entry;
}

/**
 * The composer opened: Make again's or "Use these words"' entry, else its
 * own. Returns the entry `piece_composer_opened` names.
 */
export function enterComposer(entry: ComposerEntry): ComposerEntry {
	open += 1;
	const opened = startVisit(pending ?? entry);
	pending = null;
	return opened;
}

/** The composer closed. True when the visit started no piece: it was left. */
export function leaveComposer(): boolean {
	open = Math.max(0, open - 1);
	const left = visit !== null && !visit.started;
	visit = null;
	return left;
}

/**
 * Make again or "Use these words" put words in: a new visit with that
 * entry. Returns the entry to track as opened now, or null when the
 * composer isn't up and the entry waits for it to open.
 */
export function restartVisit(entry: ComposerEntry): ComposerEntry | null {
	if (open > 0) {
		return startVisit(entry);
	}
	pending = entry;
	return null;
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
