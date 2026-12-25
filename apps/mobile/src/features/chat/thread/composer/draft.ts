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

/**
 * The plain field's text. The field empties as Send is pressed, but the message waits a moment for
 * a correction, which would otherwise stay behind in the field while the misspelled word went out.
 */
export function plainDraft() {
	let held = "";
	let last = NOTHING_SENT;
	let leaving = { before: NOTHING_SENT, correctedBy: 0, text: "" };
	return {
		/** Takes in a change, and gives what belongs in the field. */
		changed: (made: Change): string => {
			if (made.madeAt <= leaving.correctedBy) {
				leaving.text = leftInField(leaving.before, made);
				last = { clearedAt: performance.now(), sent: made.text };
				return "";
			}
			held = leftInField(last, made);
			// A trimmed field is cleared again; an untrimmed one shows that the clear has taken.
			last =
				held === made.text
					? NOTHING_SENT
					: { clearedAt: performance.now(), sent: last.sent };
			return held;
		},
		put: (text: string) => {
			// What goes back is the sent text, so the next key press must not trim it.
			last = NOTHING_SENT;
			held = text;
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
			leaving = message;
			last = { clearedAt: now, sent: held };
			held = "";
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

/** A message that didn't send goes back in the field, ahead of what was typed since. */
export const draftAfterFailure = (
	failed: string,
	typedSince: string
): string => (typedSince.trim() === "" ? failed : `${failed}\n${typedSince}`);
