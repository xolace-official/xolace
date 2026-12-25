/** How long a clear can take to reach the native field. Nobody enters a new word this fast. */
const CLEAR_TAKES_MS = 100;

/** The last send, and when its text was cleared from the field. */
export interface Sent {
	clearedAt: number;
	sent: string;
}

export const NOTHING_SENT: Sent = { clearedAt: 0, sent: "" };

/** What the field said it held, and when that was so: under load it is heard much later. */
export interface Change {
	madeAt: number;
	text: string;
}

/**
 * What belongs in the field when a change arrives after a send. One made before the clear still
 * holds the sent text, with any keys pressed since. A later one is new, even when it starts with
 * the same letters. The text can't tell them apart ("No", then "Not"), so only the time does.
 */
export function leftInField(
	{ clearedAt, sent }: Sent,
	{ madeAt, text }: Change
): string {
	"worklet";
	if (!text.startsWith(sent)) {
		return text;
	}
	const reached = text === sent ? clearedAt : clearedAt + CLEAR_TAKES_MS;
	return madeAt < reached ? text.slice(sent.length) : text;
}

/** A message put back in the field to edit, ahead of what was `typed` there. */
export interface PutBack {
	at: number;
	typed: string;
	whole: string;
}

export const NOTHING_PUT: PutBack = { at: 0, typed: "", whole: "" };

export function putAhead(text: string, typed: string, at: number): PutBack {
	"worklet";
	const whole = typed.trim() === "" ? text : `${text}\n${typed}`;
	return { at, typed, whole };
}

/**
 * What belongs in the field when a change arrives after that. A key that landed before the
 * field showed the message was added to the old text, and the field would lose the message.
 */
export function withPutBack(
	{ at, typed, whole }: PutBack,
	{ madeAt, text }: Change
): string {
	"worklet";
	const missed =
		madeAt < at + CLEAR_TAKES_MS &&
		!text.startsWith(whole) &&
		text.startsWith(typed);
	return missed ? whole + text.slice(typed.length) : text;
}

/** Which send to go by once Send was pressed again. A press that took nothing out isn't one. */
export function lastSend(before: Sent, taken: Sent): Sent {
	"worklet";
	return taken.sent === "" ? before : taken;
}

/**
 * iOS puts in the correction it was highlighting just after the finger lifts from Send: 4 to 20 ms
 * after, measured on iOS 18. A key pressed next takes 60 ms or more.
 */
const CORRECTS_WITHIN_MS = 30;
/** By then it has been heard too, unless JS is busy. */
const HEARD_WITHIN_MS = 50;
const LAST_WORD = /\S+$/;

/**
 * Whether a change just after Send corrects the message: only its last word differs. A key pressed
 * at once adds to the message, or stands alone if the field had cleared, and taken for a correction
 * it would replace the message. Neither can still hold the earlier words before a different last
 * one. With no earlier word to tell by, most of the letters must stay, so "u" to "you" is missed.
 * When in doubt, it isn't one, not even a last letter added ("becaus" to "because").
 */
function isCorrection(message: string, next: string): boolean {
	const lastWord = message.search(LAST_WORD);
	const start = message.slice(0, lastWord);
	if (lastWord < 0 || next.startsWith(message) || !next.startsWith(start)) {
		return false;
	}
	if (start !== "") {
		return next.length > start.length;
	}
	const was = [...message.toLowerCase()];
	const now = [...next.toLowerCase()];
	if (now.length < 2) {
		return false;
	}
	const spare = [...was];
	const kept = now.filter((letter) => {
		const at = spare.indexOf(letter);
		return at >= 0 && spare.splice(at, 1);
	});
	return kept.length > Math.max(was.length, now.length) / 2;
}

/**
 * The plain field's text. The field empties as Send is pressed. Where the keyboard `corrects` as
 * Send is let go, the message waits a moment for that, or the misspelled word would go out and the
 * corrected one stay behind.
 */
export function plainDraft(corrects: boolean) {
	let held = "";
	let last = NOTHING_SENT;
	let put = NOTHING_PUT;
	let leaving = { before: NOTHING_SENT, correctedBy: 0, text: "" };
	return {
		/** Takes in a change, and gives what belongs in the field. */
		changed: (made: Change): string => {
			const corrected = leftInField(leaving.before, made);
			if (
				made.madeAt <= leaving.correctedBy &&
				isCorrection(leaving.text, corrected)
			) {
				leaving.text = corrected;
				last = { clearedAt: performance.now(), sent: made.text };
				// Empty, unless a key has been pressed since.
				return held;
			}
			const left = leftInField(last, made);
			// A trimmed field is cleared again; an untrimmed one shows that the clear has taken.
			last =
				left === made.text
					? NOTHING_SENT
					: { clearedAt: performance.now(), sent: last.sent };
			held = withPutBack(put, { madeAt: made.madeAt, text: left });
			return held;
		},
		/** Puts a message back to edit, and gives what belongs in the field. */
		putBack: (text: string): string => {
			put = putAhead(text, held, performance.now());
			// It can be the sent text again, which the next key press must not trim.
			last = NOTHING_SENT;
			held = put.whole;
			return held;
		},
		/** Nothing cancels the wait, so a message still goes out when its thread is left. */
		takeOut: (lifted: number): Promise<string> => {
			// A second tap finds nothing, and the first one's message is still leaving.
			if (held === "") {
				return Promise.resolve("");
			}
			const now = performance.now();
			const liftedAt = Math.min(lifted, now);
			const message = {
				before: last,
				correctedBy: liftedAt + CORRECTS_WITHIN_MS,
				text: held,
			};
			last = { clearedAt: now, sent: held };
			put = NOTHING_PUT;
			held = "";
			if (!corrects) {
				return Promise.resolve(message.text);
			}
			leaving = message;
			// Even when Send is heard late, a turn's wait lets in the changes that queued behind it.
			const wait = Math.max(0, liftedAt + HEARD_WITHIN_MS - now);
			return new Promise((resolve) => {
				setTimeout(() => resolve(message.text), wait);
			});
		},
	};
}

/** What the field held from a moment on. */
export interface Held {
	at: number;
	text: string;
}

/**
 * Splits the field's recent texts where Send was pressed: the text it held then is sent, and any
 * keys since stay, without it.
 */
export function takenAt(
	past: Held[],
	pressedAt: number
): { left: Held[]; sent: string } {
	"worklet";
	const before = past.filter(({ at }) => at <= pressedAt);
	const sent = before.at(-1)?.text ?? "";
	const since = past.slice(before.length).map(({ at, text }) => ({
		at,
		text: text.startsWith(sent) ? text.slice(sent.length) : text,
	}));
	return { left: [{ at: pressedAt, text: "" }, ...since], sent };
}

/** The blocked message the next send takes the place of. Emptying the field doesn't end it. */
export function blockedEdit() {
	let itemId: string | undefined;
	let inField = false;
	return {
		emptied: () => {
			inField = false;
		},
		/** Whether its text is to be put in the field: not if it is there already. */
		start: (next: string) => {
			const put = !inField || itemId !== next;
			itemId = next;
			inField = true;
			return put;
		},
		/** For the message being sent. */
		taken: () => {
			const replaced = itemId;
			itemId = undefined;
			inField = false;
			return replaced;
		},
	};
}
