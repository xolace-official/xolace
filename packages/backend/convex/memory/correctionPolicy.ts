import { admitItems, type SessionSource } from "./itemPolicy";
import type { MemoryItemType } from "./itemValidators";

const NON_WORD_CHARS = /[^\p{L}']+/u;
const POSSESSIVE_SUFFIX = /'s$/;

// =============================================================
// THE CORRECTION POLICY (#1082, spec #1073): what a user's words may change
// in what Xolace keeps, whatever the model proposed. Pure.
//
// - Facts only: a fact, a person or a preference. Never a feeling or a mood,
//   on either side: two sad Sundays never contradict each other.
// - Only in their own words: a correction rests on a quote of what they said.
// - What the new version says is held to the extraction policy, as any item
//   is (crisis, people only, names, numbers, health, do-not-record).
// - Read for at all: Xolace Plus's words always, a free user's only when they
//   sound like a correction (`CORRECTION_CUES`).
// =============================================================

/** The item types a correction may change. */
const CORRECTABLE_TYPES: readonly MemoryItemType[] = [
	"fact",
	"person",
	"preference",
];

/**
 * Words that make a sentence about how someone feels rather than what is so.
 * Deliberately broad: refusing a correction costs one stale fact, treating a
 * mood as one rewrites how they felt.
 */
const FEELING_WORDS = new Set([
	"afraid",
	"angry",
	"anxious",
	"ashamed",
	"awful",
	"calm",
	"cheerful",
	"depressed",
	"difficult",
	"drained",
	"emotion",
	"emotional",
	"emotions",
	"empty",
	"exhausted",
	"feel",
	"feeling",
	"feelings",
	"feels",
	"felt",
	"frustrated",
	"furious",
	"glad",
	"grief",
	"guilty",
	"happy",
	"hard",
	"heavy",
	"hopeful",
	"hopeless",
	"horrible",
	"jealous",
	"lonely",
	"mad",
	"miserable",
	"mood",
	"moods",
	"moody",
	"nervous",
	"numb",
	"overwhelmed",
	"panicky",
	"relieved",
	"rough",
	"sad",
	"sadness",
	"scared",
	"stressed",
	"struggle",
	"struggled",
	"struggles",
	"struggling",
	"tense",
	"terrible",
	"tired",
	"tough",
	"unhappy",
	"upset",
	"worried",
]);

/** Whether a sentence is about a feeling or a mood, never a fact. */
export const aboutFeeling = (text: string) =>
	text
		.toLowerCase()
		.split(NON_WORD_CHARS)
		.some((word) => FEELING_WORDS.has(word.replace(POSSESSIVE_SUFFIX, "")));

/** Whether a kept item is one a user's words may correct. */
export const isCorrectable = (item: { type: MemoryItemType; text: string }) =>
	CORRECTABLE_TYPES.includes(item.type) && !aboutFeeling(item.text);

/**
 * What a correction tends to sound like (#1082): a free user's words go to the
 * correction read only when one of these is in them; Xolace Plus's always do.
 * Matched on the lowercased words, curly apostrophes made straight. Missing a
 * correction costs one stale fact; a false cue costs one quick call.
 */
export const CORRECTION_CUES: readonly RegExp[] = [
	/\bnot\b/,
	/\bactually\b/,
	/\b(?:wasn't|isn't|aren't|weren't)\b/,
	/\bi meant\b/,
	/\bit was my\b/,
	/(?:^|[.!?]\s*)no\b|\bno,/,
	/\bwrong\b/,
	/\bcorrection\b/,
	/\bno longer\b/,
	/\banymore\b/,
	// Set right as news rather than a denial (#1082 follow-up): "turns out
	// it's Friday", "changed my mind", "the other one instead".
	/\bturn(?:s|ed)? out\b/,
	/\bchanged? my mind\b/,
	/\binstead\b/,
	/\bmy (?:actual|real)\b/,
	/\bfell through\b/,
	/\bmy mistake\b/,
];

/** Whether these words read like a correction: one of `CORRECTION_CUES`. */
export function soundsLikeCorrection(words: string): boolean {
	const said = words.toLowerCase().replaceAll("\u2019", "'");
	return CORRECTION_CUES.some((cue) => cue.test(said));
}

/** A correction the model proposed, against the item it names. */
export interface CorrectionCandidate {
	item: { type: MemoryItemType; text: string; importance: number };
	quote: string;
	text: string;
}

/**
 * Whether memory may keep a correction, and the quote it rests on: null
 * when the policy refuses it.
 */
export function admitCorrection(
	candidate: CorrectionCandidate,
	source: SessionSource,
	doNotRecord: string[]
): { quote: string } | null {
	if (!isCorrectable(candidate.item) || aboutFeeling(candidate.text)) {
		return null;
	}
	const [admitted] = admitItems(
		[
			{
				importance: candidate.item.importance,
				origin: "stated",
				quote: candidate.quote,
				text: candidate.text,
				type: candidate.item.type,
			},
		],
		source,
		doNotRecord
	);
	return admitted?.origin === "stated" && admitted.quote
		? { quote: admitted.quote }
		: null;
}
