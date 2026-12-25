/** A change with exactly the sent text this soon is the send's own echo, not a new message. */
const ECHO_MS = 150;
/** The longest a clear is waited for. A slow phone can take most of a second. */
const CLEARING_MS = 2000;

/** A send whose clear may not have reached the native field yet. */
export interface Sent {
	/** What the field last said it held. */
	seen: string;
	sent: string;
	/** How long ago it was sent, in ms. */
	since: number;
}

/**
 * What belongs in the field when a change arrives after a send. The native field ignores a
 * clear that a key press overtook, and then holds the sent text plus that key. More than one
 * key at once is a word swiped, dictated or pasted into the empty field.
 */
export function leftInField({ seen, sent, since }: Sent, text: string): string {
	if (!text.startsWith(sent)) {
		return text;
	}
	if (text === sent) {
		return since < ECHO_MS ? "" : text;
	}
	const oneKey = [...text].length - [...seen].length <= 1;
	return oneKey && since < CLEARING_MS ? text.slice(sent.length) : text;
}

/** A message that didn't send goes back in the field, ahead of what was typed since. */
export const draftAfterFailure = (
	failed: string,
	typedSince: string
): string => (typedSince.trim() === "" ? failed : `${failed}\n${typedSince}`);
