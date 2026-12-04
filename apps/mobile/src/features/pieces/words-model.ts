import { PIECES_COPY as C } from "./copy";

/**
 * What the composer holds (#998): the words and the length, and the
 * maker's lyrics with the Lyrics chip (#1000). Lyrics written while the
 * chip is off stay, for switching back on, but aren't sent.
 */
export type Words = {
	description: string;
	lengthS: number;
	lyrics: string;
	lyricsOn: boolean;
};

/** The words a failed or refused card hands back: lyrics only on a sung piece. */
export type CardWords = {
	description: string;
	lengthS: number;
	lyrics?: string;
};

/** The length the composer starts at: 1 min for an instrumental (#995 story 18). */
export const DEFAULT_LENGTH_S = 60;
/** With lyrics, 2 min (#982), until the maker picks a length. */
const SUNG_LENGTH_S = 120;

/** An empty composer. */
export const NO_WORDS: Words = {
	description: "",
	lengthS: DEFAULT_LENGTH_S,
	lyrics: "",
	lyricsOn: false,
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

/**
 * What Draft for me drafts (#1000): lyrics, once Lyrics is on and there's
 * a description to write them for; the description otherwise.
 */
export const draftTarget = (words: Words): "description" | "lyrics" =>
	words.lyricsOn && words.description.trim() ? "lyrics" : "description";

/**
 * "Use these words" on a failed card (#998), or Use this / Edit mine on a
 * refused one (#999): the card's words, length and lyrics (#1000),
 * exactly, and whether to ask first because the composer holds other words.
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
			(writingLyrics !== undefined && writingLyrics !== card.lyrics?.trim()),
		words: {
			description: card.description,
			lengthS: card.lengthS,
			lyrics: card.lyrics ?? "",
			lyricsOn: card.lyrics !== undefined,
		},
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
		words: { description, lengthS, ...(lyrics !== undefined && { lyrics }) },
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
				},
			},
			mine,
		],
		line: harmful ? C.refused : C.namesSuggestion,
		suggestion,
	};
}
