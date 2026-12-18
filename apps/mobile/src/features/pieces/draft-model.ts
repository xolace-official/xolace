import { lyricsToSend, type Words } from "./words-model";

/**
 * Draft for me (#1000): what it drafts from the composer's words, what its
 * chip's menu offers, and the words with a draft laid in.
 */

/** What one Draft for me drafts (#1000): the description, or lyrics. */
export type DraftTarget = "description" | "lyrics";

/**
 * What Draft for me drafts on a single tap (#1000): lyrics, once Lyrics is
 * on and no plan holds the lines (#1001), with the description too when
 * there's none yet (one draft writes both); the description otherwise.
 */
export const draftTarget = (words: Words): DraftTarget =>
	words.lyricsOn && !words.sections ? "lyrics" : "description";

/**
 * A pick from the Draft for me chip's menu: lyrics into an empty lyrics
 * field ("lyrics"), new lyrics in place of the field's ("newLyrics"), the
 * field's lines kept and written around ("finishLyrics"), or the
 * description polished.
 */
export type DraftChoice =
	| "lyrics"
	| "newLyrics"
	| "finishLyrics"
	| "description";

/**
 * What the Draft for me chip offers. With Lyrics on and no plan: a menu
 * once there's a choice to make, writing new lyrics or finishing the
 * written ones when the lyrics field has words, and polishing the description when one is
 * written. With neither, or for an instrumental or a kept plan, one tap:
 * `draftTarget`'s.
 */
export function draftChoices(words: Words): DraftChoice[] {
	const target = draftTarget(words);
	if (target === "description") {
		return [target];
	}
	const lyrics: DraftChoice[] =
		lyricsToSend(words) === undefined
			? ["lyrics"]
			: ["newLyrics", "finishLyrics"];
	const described = words.description.trim() !== "";
	return described ? [...lyrics, "description"] : lyrics;
}

/** The field a pick drafts: every lyrics choice drafts the lyrics. */
export const draftedField = (choice: DraftChoice): DraftTarget =>
	choice === "description" ? "description" : "lyrics";

/**
 * The lyrics a lyrics draft sends: none for "newLyrics", so the model
 * writes fresh ones; the lyrics field's otherwise (`lyricsToSend`), kept
 * exactly.
 */
export const lyricsForDraft = (
	words: Words,
	choice?: DraftChoice
): string | undefined =>
	choice === "newLyrics" ? undefined : lyricsToSend(words);

/**
 * A draft Xolace handed back (#1000): the text for the field drafted, and
 * a description too when lyrics were drafted with none to write them for.
 */
export interface Drafted {
	description?: string;
	text: string;
}

/** The composer's words with a draft in its field, and the description it came with. */
export const withDraft = (
	words: Words,
	what: DraftTarget,
	drafted: Drafted
): Words => ({
	...words,
	[what]: drafted.text,
	...(drafted.description !== undefined && {
		description: drafted.description,
	}),
});
