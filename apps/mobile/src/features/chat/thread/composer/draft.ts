import type { Whose } from "../../outbox/drafts";
import {
	between,
	type Change,
	CLEAR_TAKES_MS,
	CORRECTS_WITHIN_MS,
} from "./change";
import type { FieldText } from "./composer-row-props";
import { fieldWith, type Heard, landed, swapTo } from "./swap";

/** The last send, and when its text was cleared from the field. */
export interface Sent {
	clearedAt: number;
	sent: string;
	/** The text shown since. It can start with the sent one, and then holds it by right. */
	shown?: string;
}

export const NOTHING_SENT: Sent = { clearedAt: 0, sent: "" };

/**
 * What belongs in the field when a change arrives after a send. One made before the clear still
 * holds the sent text, with any keys pressed since. A later one is new, even when it starts with
 * the same letters. The text can't tell them apart ("No", then "Not"), so only the time does.
 */
export function leftInField(
	{ clearedAt, sent, shown }: Sent,
	{ madeAt, text }: Change
): string {
	"worklet";
	const typed = text.length - sent.length;
	const isShown = shown !== undefined && between(shown, text) <= typed;
	if (!text.startsWith(sent) || isShown) {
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
export function plainDraft(corrects: boolean, starts: FieldText) {
	let swap = fieldWith(starts.key, starts.text);
	let last = NOTHING_SENT;
	let leaving = { before: NOTHING_SENT, correctedBy: 0, text: "" };
	const holds = (): Heard => ({ key: swap.key, text: swap.text });
	return {
		/** Takes in a change, and gives what belongs in the field. */
		changed: (made: Change): Heard => {
			const corrected = leftInField(leaving.before, made);
			if (
				made.madeAt <= leaving.correctedBy &&
				isCorrection(leaving.text, corrected)
			) {
				leaving.text = corrected;
				last = { ...last, clearedAt: performance.now(), sent: made.text };
				// Without the message, but with any key pressed since.
				return holds();
			}
			const text = leftInField(last, made);
			// A trimmed field is cleared again; an untrimmed one shows that the clear has taken.
			last =
				text === made.text
					? NOTHING_SENT
					: { ...last, clearedAt: performance.now() };
			const { heard, swap: now } = landed(swap, { madeAt: made.madeAt, text });
			swap = now;
			return heard;
		},
		holds,
		/** Shows a text in place of the field's, ahead of what is there if that is to `keep`. */
		show: (text: string, key: Whose, keep: boolean): Heard => {
			const next = keep ? text + swap.text : text;
			swap = swapTo(swap, { at: performance.now(), key, text: next });
			last = { ...last, shown: next };
			return holds();
		},
		/** Nothing cancels the wait, so a message still goes out when its thread is left. */
		takeOut: (lifted: number): Promise<string> => {
			// A second tap finds nothing, and the first one's message is still leaving.
			if (swap.text === "") {
				return Promise.resolve("");
			}
			const now = performance.now();
			const liftedAt = Math.min(lifted, now);
			const message = {
				before: last,
				correctedBy: liftedAt + CORRECTS_WITHIN_MS,
				text: swap.text,
			};
			last = { clearedAt: now, sent: swap.text };
			swap = fieldWith(swap.key, "");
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
