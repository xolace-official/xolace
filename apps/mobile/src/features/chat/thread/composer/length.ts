import { CHAT_MESSAGE_MAX_CHARS } from "@xolace/backend/shared";
import { CHARACTER } from "../../emoji/character";

const EACH = new RegExp(CHARACTER, "gu");

/** Characters as a person counts them, which is how the server counts. Hermes can lack `Intl.Segmenter`. */
function charactersIn(text: string): number {
	if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
		const segmenter = new Intl.Segmenter(undefined, {
			granularity: "grapheme",
		});
		let count = 0;
		for (const _ of segmenter.segment(text)) {
			count += 1;
		}
		return count;
	}
	return text.match(EACH)?.length ?? 0;
}

/**
 * How many characters a message is over the longest the server takes (`requireShape`), as it would
 * be sent; 0 when it fits. The server's limit in bytes isn't checked here: no keyboard reaches it
 * first, and a message it refuses still shows why.
 */
export function overBy(text: string): number {
	const sent = text.trim();
	// Never more characters than UTF-16 units, so most messages aren't counted.
	if (sent.length <= CHAT_MESSAGE_MAX_CHARS) {
		return 0;
	}
	return Math.max(0, charactersIn(sent) - CHAT_MESSAGE_MAX_CHARS);
}
