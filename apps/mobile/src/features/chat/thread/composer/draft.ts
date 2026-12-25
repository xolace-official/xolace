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
