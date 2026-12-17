import { MEMORY_TOPIC_MAX_CHARS } from "../lib/shared";
import {
	mentionsAll,
	type ProposedItem,
	wordsOf,
	writingOf,
} from "./itemPolicy";

const TRAILING_PUNCTUATION = /[.!?]+$/u;

// =============================================================
// FORGET A TOPIC (#1081, ADR 0012). Pure.
//
// A user says what to forget in their words ("what I said about my ex").
// The topic is what they named, without the asking, and it covers every
// memory item that mentions all its words, in its sentence, quote or tool.
// That is the same rule the do-not-record list keeps by (`admitItems`,
// `withoutForgotten`), so the preview shows exactly what the topic's entry
// keeps Xolace from learning again. Matching words costs no model or
// embedding call; an item said in other words can still be forgotten on its
// own from the screen.
//
// The flow lives in memory/remember.ts: `previewTopic` lists the items a
// topic covers through the gate; `forgetTopic` takes the preview's exact ids,
// checks each through the gate again and never searches again, then makes
// one `forgetItems` call plus `recordTopic`'s do-not-record entry in their
// words (with the forget's `forgetId`, so undo takes it back). `doNotRecord`
// lists the entries and `clearDoNotRecord` deletes one, so extraction and
// episode rebuilds may learn it again.
// =============================================================

/** The asking around a topic: "forget", "everything", "what I told you about". */
const ASKING =
	/^(?:please|hey|xolace|can you|could you|forget|about|everything|anything|all|of|the stuff|stuff|what(?:ever)?|i(?:'ve| have)?|ever|said|say|told(?: you)?|tell you|talked|mentioned|shared|regarding)(?=[\s,]|$)[\s,]*/i;

/** What they asked Xolace to forget, in their words, without the asking. */
export function topicPhrase(text: string): string {
	let phrase = text.trim().replace(TRAILING_PUNCTUATION, "");
	for (let next = phrase.replace(ASKING, ""); next !== phrase; ) {
		phrase = next;
		next = phrase.replace(ASKING, "");
	}
	return phrase.trim();
}

/**
 * The topic a forget keeps, or "" when there is none to keep: they wrote more
 * than a topic, or named only small words ("him", "it"), which a do-not-record
 * entry could never block by. The preview and the forget both read this.
 */
export function topicOf(text: string): string {
	if (text.length > MEMORY_TOPIC_MAX_CHARS) {
		return "";
	}
	const topic = topicPhrase(text);
	return wordsOf(topic).size > 0 ? topic : "";
}

/** Whether a memory item is about the topic: it mentions all its words. */
export function coversTopic(
	item: Pick<ProposedItem, "quote" | "text" | "tool">,
	topic: string
): boolean {
	const words = wordsOf(topic);
	return words.size > 0 && mentionsAll(writingOf(item), words);
}
