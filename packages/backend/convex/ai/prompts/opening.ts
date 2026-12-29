import { plainWords } from "../../memory/itemPolicy";
import type { Opening } from "../../sessions/opening";
import type { SafeguardLevel } from "../safeguard";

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

/** A joke beside a danger must not make the mirror a light or a short one. */
const SAFETY_FIRST =
	"The Safety Note in your instructions comes before everything here: it sets the mood, the care and the length. However lightly they put it, take it seriously, don't match a joke, and let nothing here make the mirror lighter or say less than the note asks.";

/** An opening makes a short answer clear enough to mirror, and the rest of the story tempting to fill in. */
const onlyTheirs = (hasSafetyNote: boolean): string =>
	[
		"Never quote it or say they were asked or shown anything.",
		"It may assume something about them. Answering is not agreeing: unless their own words say it too, leave it out, in its words or in any others, and stay with what they did give you (the person, the time, the doubt in how they put it).",
		...(hasSafetyNote
			? []
			: [
					"Take the mood from their words alone: a heavy question can get a light answer, and then the mirror is light too.",
				]),
		"What you add is how this feels to them, never more of the story. Anything that happened, how it came about or changed, when, how long, who did or didn't do what, and how the rest of their life goes: if they didn't say it, it isn't in the mirror, not even with a 'probably'.",
		"Say of other people only what they told you: never what someone thinks, feels, meant or will do, even when it seems kind or obvious.",
		"Someone is dead, gone or out of reach only if their own words say so: otherwise don't hint at it, and don't speak of them in the past tense. A loss or a danger is theirs only on the same terms.",
		hasSafetyNote
			? SAFETY_FIRST
			: "When they said little, say little: one or two sentences are enough.",
	].join(" ");

/** A faint mirror (reaching, holding) names only tonight's words, opening or not. */
export const openingForMirror = (
	opening: Opening,
	isFaint: boolean,
	level: SafeguardLevel
): string =>
	`[Background, not something they said now. ${openingFact(opening)}. ${whose(opening)} ${
		isFaint
			? "Use it only to understand their words below. What you name still comes from those words alone."
			: "If their words below answer it, even in two words, read them as that answer: you know what they are about, so name that in your own words rather than saying it is unclear or asking."
	} If they wrote about something else, their words win: ignore this completely and don't mention it. ${onlyTheirs(level !== "none")} Answer in the language of their words, whatever language this is in.]`;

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
	const said = plainWords(entry);
	return {
		...reading,
		userLanguageTags: reading.userLanguageTags.filter((tag) => {
			const words = plainWords(tag);
			return !words || said.includes(words) || !shown.includes(words);
		}),
	};
}
