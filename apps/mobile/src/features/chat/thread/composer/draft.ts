/** How long a clear can take to reach the native field. Nobody enters a new word this fast. */
const CLEAR_TAKES_MS = 100;

/** The last send, and when its text was cleared from the field. */
export interface Sent {
	clearedAt: number;
	sent: string;
}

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
	if (!text.startsWith(sent)) {
		return text;
	}
	const reached = text === sent ? clearedAt : clearedAt + CLEAR_TAKES_MS;
	return madeAt < reached ? text.slice(sent.length) : text;
}

/** A message that didn't send goes back in the field, ahead of what was typed since. */
export const draftAfterFailure = (
	failed: string,
	typedSince: string
): string => (typedSince.trim() === "" ? failed : `${failed}\n${typedSince}`);
