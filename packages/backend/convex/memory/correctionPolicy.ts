import { admitItems, onDoNotRecord, type SessionSource } from "./itemPolicy";
import type { MemoryItemType } from "./itemValidators";

const NON_WORD_CHARS = /[^\p{L}']+/u;
const POSSESSIVE_SUFFIX = /'s$/;

const CORRECTABLE_TYPES: readonly MemoryItemType[] = [
	"fact",
	"person",
	"preference",
];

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

export const aboutFeeling = (text: string) =>
	text
		.toLowerCase()
		.split(NON_WORD_CHARS)
		.some((word) => FEELING_WORDS.has(word.replace(POSSESSIVE_SUFFIX, "")));

export const isCorrectable = (item: { type: MemoryItemType; text: string }) =>
	CORRECTABLE_TYPES.includes(item.type) && !aboutFeeling(item.text);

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
	/\bturn(?:s|ed)? out\b/,
	/\bchanged? my mind\b/,
	/\binstead\b/,
	/\bmy (?:actual|real)\b/,
	/\bfell through\b/,
	/\bmy mistake\b/,
];

export function soundsLikeCorrection(words: string): boolean {
	const said = words.toLowerCase().replaceAll("\u2019", "'");
	return CORRECTION_CUES.some((cue) => cue.test(said));
}

export interface CorrectionCandidate {
	item: { type: MemoryItemType; text: string; importance: number };
	quote: string;
	text: string;
}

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

/**
 * Whether memory can keep lines a person wrote on a kit tool (#1243): never a
 * number, an address or a full name, nor what's on their Never learn list. A
 * feeling is fine here: "when I feel anxious" is what a tool is for.
 */
export function keepsToolLines(
	lines: string[],
	doNotRecord: string[]
): "kept" | "never_learn" | "refused" {
	const written = lines.filter((line) => line !== "");
	const admitted = written.every(
		(line) =>
			admitItems(
				[
					{
						importance: 0,
						origin: "stated",
						quote: line,
						text: line,
						type: "tool",
					},
				],
				{ crisis: false, peopleOnly: false, text: line },
				[]
			).length > 0
	);
	if (!admitted) {
		return "refused";
	}
	return onDoNotRecord({ text: written.join(" ") }, doNotRecord)
		? "never_learn"
		: "kept";
}
