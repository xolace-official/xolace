import type { api } from "@xolace/backend/api";
import type { FunctionArgs } from "convex/server";
import { PIECES_COPY as C } from "./copy";

/**
 * A piece's section plan (#1001): styles for the whole piece, and its
 * parts with a name, a relative weight, their own styles and their lines.
 */
export type PlanSections = NonNullable<
	FunctionArgs<typeof api.pieces.make.generate>["sections"]
>;

/**
 * What the composer holds (#998): the words and the length, and the
 * maker's lyrics with the Lyrics chip (#1000), and the plan the Sections
 * sheet kept (#1001). Lyrics, or a plan's lines, written while the chip is
 * off stay, for switching back on, but aren't sent.
 */
export type Words = {
	description: string;
	lengthS: number;
	lyrics: string;
	lyricsOn: boolean;
	sections: PlanSections | null;
};

/**
 * The words a failed or refused card hands back: lyrics only on a sung
 * piece, and the plan it was made from (#1001).
 */
export type CardWords = {
	description: string;
	lengthS: number;
	lyrics?: string;
	sections?: PlanSections;
};

/** The length the composer starts at: 1 min for an instrumental (#995 story 18). */
const DEFAULT_LENGTH_S = 60;
/** With lyrics, 2 min (#982), until the maker picks a length. */
const SUNG_LENGTH_S = 120;

/** An empty composer. */
export const NO_WORDS: Words = {
	description: "",
	lengthS: DEFAULT_LENGTH_S,
	lyrics: "",
	lyricsOn: false,
	sections: null,
};

/**
 * The Lyrics chip (#1000): the length follows it (1 min, 2 min with
 * lyrics) until the maker has picked one (`picked`); the lyrics written
 * stay either way.
 */
export function toggleLyrics(
	words: Words,
	on: boolean,
	picked: boolean
): Words {
	const lengthS = on ? SUNG_LENGTH_S : DEFAULT_LENGTH_S;
	return { ...words, lyricsOn: on, ...(!picked && { lengthS }) };
}

/** The lyrics generate sends: trimmed, with Lyrics on, or none for an instrumental. */
export const lyricsToSend = (words: Words): string | undefined =>
	(words.lyricsOn && words.lyrics.trim()) || undefined;

/** A part's lines, each trimmed, blank ones dropped; "" for none. */
export const tidyLines = (lines: string | undefined) =>
	(lines ?? "")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean)
		.join("\n");

/**
 * The plan generate sends (#1001): each part's lines trimmed, blank ones
 * left off, and no lines at all with Lyrics off; none without a plan.
 */
export function sectionsToSend(words: Words): PlanSections | undefined {
	if (!words.sections) {
		return;
	}
	return {
		sections: words.sections.sections.map(({ lines, ...part }) => {
			const sung = words.lyricsOn ? tidyLines(lines) : "";
			return sung ? { ...part, lines: sung } : part;
		}),
		styles: words.sections.styles,
	};
}

/**
 * What the piece will sing: with a plan, its parts' lines (#1001); without
 * one, the lyrics; with Lyrics off, nothing.
 */
export function sungWords(words: Words): string {
	if (!words.lyricsOn) {
		return "";
	}
	if (!words.sections) {
		return words.lyrics.trim();
	}
	return planLines(words.sections);
}

/** A plan's lines, part by part, a blank line between parts. */
export const planLines = (plan: PlanSections): string =>
	plan.sections
		.map((s) => tidyLines(s.lines))
		.filter(Boolean)
		.join("\n\n");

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
 * What the Draft for me chip offers: with Lyrics on, no plan and a
 * description written, a menu of drafting lyrics or polishing that
 * description; otherwise one tap, `draftTarget`'s.
 */
export function draftChoices(words: Words): DraftTarget[] {
	const target = draftTarget(words);
	const described = words.description.trim() !== "";
	return target === "lyrics" && described
		? ["lyrics", "description"]
		: [target];
}

/**
 * A draft Xolace handed back (#1000): the text for the field drafted, and
 * a description too when lyrics were drafted with none to write them for.
 */
export type Drafted = { text: string; description?: string };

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

const samePlan = (a: PlanSections | null, b: PlanSections | undefined) =>
	JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * "Use these words" on a failed card (#998), or Use this / Edit mine on a
 * refused one (#999): the card's words, length, lyrics (#1000) and plan
 * (#1001), exactly, and whether to ask first because the composer holds
 * other words.
 */
export function reuseWords(
	current: Words,
	card: CardWords
): { ask: boolean; words: Words } {
	const writing = current.description.trim();
	const writingLyrics = lyricsToSend(current);
	return {
		ask:
			(writing.length > 0 && writing !== card.description.trim()) ||
			(writingLyrics !== undefined && writingLyrics !== card.lyrics?.trim()) ||
			(current.sections !== null && !samePlan(current.sections, card.sections)),
		words: {
			description: card.description,
			lengthS: card.lengthS,
			lyrics: card.lyrics ?? "",
			lyricsOn: card.lyrics !== undefined,
			sections: card.sections ?? null,
		},
	};
}

/**
 * Make again on a ready piece (#1007): only what the maker asked for (the
 * words, their lyrics or none, the length and the plan they shaped), never
 * what ElevenLabs made of them, back in the composer, asking first as
 * "Use these words" does. The new piece is its own, linked back by `madeFrom`.
 */
export function makeAgain<Id extends string>(
	current: Words,
	{ _id, description, lengthS, lyrics, sections }: CardWords & { _id: Id }
): { ask: boolean; madeFrom: Id; words: Words } {
	return {
		...reuseWords(current, {
			description,
			lengthS,
			...(lyrics !== undefined && { lyrics }),
			...(sections && { sections }),
		}),
		madeFrom: _id,
	};
}

/** Why ElevenLabs turned a piece's words away, as the card shows it (#999). */
export type Refusal = { kind: "names" | "harmful"; suggestion?: string };

/** What a refused card offers to put back in the composer. */
type RefusedChoice = { id: "use" | "edit"; label: string; words: CardWords };

/**
 * A refused card (#999): why, ElevenLabs' suggestion if it gave one, and
 * what the maker can put back in the composer. A harmful refusal reads as
 * a content refusal, never a crisis.
 */
export function refusedCard({
	description,
	lengthS,
	lyrics,
	sections,
	refusal,
}: CardWords & { refusal: Refusal }): {
	choices: RefusedChoice[];
	line: string;
	suggestion?: string;
} {
	const harmful = refusal.kind === "harmful";
	const mine: RefusedChoice = {
		id: "edit",
		label: C.editMine,
		words: {
			description,
			lengthS,
			...(lyrics !== undefined && { lyrics }),
			...(sections && { sections }),
		},
	};
	const { suggestion } = refusal;
	if (!suggestion) {
		return { choices: [mine], line: harmful ? C.refused : C.names };
	}
	return {
		choices: [
			{
				id: "use",
				label: C.useThis,
				words: {
					description: suggestion,
					lengthS,
					...(lyrics !== undefined && { lyrics }),
					...(sections && { sections }),
				},
			},
			mine,
		],
		line: harmful ? C.refused : C.namesSuggestion,
		suggestion,
	};
}
