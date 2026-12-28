import { plainWords } from "../../memory/itemPolicy";
import type { Opening } from "../../sessions/opening";

/** The opening as a quoted fact. JSON-quoted, so its text can't close the quote. */
export const openingFact = ({ kind, text }: Opening): string =>
	kind === "line"
		? `Before writing they were shown a line of their own, written another time: ${JSON.stringify(text)}`
		: `Before they wrote, Xolace asked: ${JSON.stringify(text)}`;

const whose = ({ kind }: Opening): string =>
	kind === "line"
		? "It is not what they are saying now."
		: "Those are Xolace's words, never theirs.";

const standsFor = ({ kind }: Opening): string =>
	kind === "line"
		? "'still do' after their line 'I miss my sister' stands for 'I still miss my sister': 5, not 1"
		: "'my sister' after 'Who do you miss?' stands for 'I miss my sister': 5, not 2";

export const openingForClassifier = (opening: Opening): string =>
	`[Background, not part of the input. ${openingFact(opening)}. ${whose(opening)} Use it only to understand what a short answer is about: when the input answers it, score specificity for the whole sentence the answer stands for (${standsFor(opening)}). That changes specificity alone. If the input is about something else, ignore this. Every other field comes from the input between the --- lines, scored as if nothing had been shown: a heavy question is not a heavy answer, so take no emotion, intensity, risk, follow-up, support need or userLanguageTags from it. 'my sister, she cracked me up today' is joy, whatever was asked.]`;

/** A faint mirror (reaching, holding) names only tonight's words, opening or not. */
export const openingForMirror = (opening: Opening, isFaint: boolean): string =>
	`[Background, not something they said now. ${openingFact(opening)}. ${whose(opening)} ${
		isFaint
			? "Use it only to understand their words below. What you name still comes from those words alone."
			: "If their words below answer it, even in two words, read them as that answer: you know what they are about, so name that in your own words rather than saying it is unclear or asking."
	} If they wrote about something else, their words win: ignore this completely and don't mention it. Never quote it or say they were asked or shown anything, and never claim they said or feel anything only this says: a loss, a death or a danger is theirs only if their own words say so. Answer in the language of their words, whatever language this is in.]`;

export const openingForMemory = (opening: Opening): string =>
	`(background, never something to record: ${openingFact(opening)})`;

/**
 * A reading without any "their words" it lifted from the opening: those are
 * shown and kept as the user's own (the mirror, the distiller, memory).
 * Compared as plain words: a model straightens the opening's curly apostrophes.
 */
export function withoutOpeningWords<T extends { userLanguageTags: string[] }>(
	reading: T,
	opening: Opening | undefined,
	entry: string
): T {
	if (!opening) {
		return reading;
	}
	const shown = plainWords(opening.text);
	const said = ` ${plainWords(entry)} `;
	return {
		...reading,
		userLanguageTags: reading.userLanguageTags.filter((tag) => {
			const words = plainWords(tag);
			return !words || said.includes(` ${words} `) || !shown.includes(words);
		}),
	};
}
