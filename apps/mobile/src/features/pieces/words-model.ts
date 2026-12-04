import { PIECES_COPY as C } from "./copy";

/** What the composer holds: the words and the length (#998). */
export type Words = { description: string; lengthS: number };

/** The length the composer starts at: 1 min for an instrumental (#995 story 18). */
export const DEFAULT_LENGTH_S = 60;

/**
 * "Use these words" on a failed card (#998), or Use this / Edit mine on a
 * refused one (#999): the card's words and length,
 * exactly, and whether to ask first because the composer holds other words.
 */
export function reuseWords(
	current: Words,
	card: Words
): { ask: boolean; words: Words } {
	const writing = current.description.trim();
	return {
		ask: writing.length > 0 && writing !== card.description.trim(),
		words: { description: card.description, lengthS: card.lengthS },
	};
}

/** Why ElevenLabs turned a piece's words away, as the card shows it (#999). */
export type Refusal = { kind: "names" | "harmful"; suggestion?: string };

/** What a refused card offers to put back in the composer. */
type RefusedChoice = { id: "use" | "edit"; label: string; words: Words };

/**
 * A refused card (#999): why, ElevenLabs' suggestion if it gave one, and
 * what the maker can put back in the composer. A harmful refusal reads as
 * a content refusal, never a crisis.
 */
export function refusedCard({
	description,
	lengthS,
	refusal,
}: Words & { refusal: Refusal }): {
	choices: RefusedChoice[];
	line: string;
	suggestion?: string;
} {
	const harmful = refusal.kind === "harmful";
	const mine: RefusedChoice = {
		id: "edit",
		label: C.editMine,
		words: { description, lengthS },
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
				words: { description: suggestion, lengthS },
			},
			mine,
		],
		line: harmful ? C.refused : C.namesSuggestion,
		suggestion,
	};
}
