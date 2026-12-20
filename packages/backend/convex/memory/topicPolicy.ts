import { MEMORY_TOPIC_MAX_CHARS } from "../lib/shared";
import {
	mentionsAll,
	type ProposedItem,
	wordsOf,
	writingOf,
} from "./itemPolicy";

const TRAILING_PUNCTUATION = /[.!?]+$/u;

const ASKING =
	/^(?:please|hey|xolace|can you|could you|forget|about|everything|anything|all|of|the stuff|stuff|what(?:ever)?|i(?:'ve| have)?|ever|said|say|told(?: you)?|tell you|talked|mentioned|shared|regarding)(?=[\s,]|$)[\s,]*/i;

export function topicPhrase(text: string): string {
	let phrase = text.trim().replace(TRAILING_PUNCTUATION, "");
	for (let next = phrase.replace(ASKING, ""); next !== phrase; ) {
		phrase = next;
		next = phrase.replace(ASKING, "");
	}
	return phrase.trim();
}

export function topicOf(text: string): string {
	if (text.length > MEMORY_TOPIC_MAX_CHARS) {
		return "";
	}
	const topic = topicPhrase(text);
	return wordsOf(topic).size > 0 ? topic : "";
}

export function coversTopic(
	item: Pick<ProposedItem, "quote" | "text" | "tool">,
	topic: string
): boolean {
	const words = wordsOf(topic);
	return words.size > 0 && mentionsAll(writingOf(item), words);
}
