export interface RefinementTurn {
	turnNumber: number;
	userFeedback?: string;
	userInput?: string;
}

const SECTION_LABEL: Record<string, string> = {
	not_quite: '[After "not quite" — free text]',
	say_more: '[After "say more" — free text]',
};

export function buildAccumulatedInput(
	rawInput: string,
	turns: RefinementTurn[]
): string {
	const added = turns
		.filter((t) => (t.userInput ?? "").trim().length > 0)
		.sort((a, b) => a.turnNumber - b.turnNumber);

	if (added.length === 0) {
		return rawInput;
	}

	return [
		`[Original]\n${rawInput}`,
		...added.map(
			(t) =>
				`${
					SECTION_LABEL[t.userFeedback ?? ""] ??
					"[After refinement — free text]"
				}\n${(t.userInput as string).trim()}`
		),
	].join("\n\n");
}

export interface EntryInput {
	entryType?: string;
	rawInput?: string;
	textures?: readonly string[];
}

const WORDS_ONLY = "word_cloud";

export function entryForAi({
	rawInput = "",
	entryType,
	textures,
}: EntryInput): string {
	if (!textures?.length) {
		return rawInput;
	}
	const picked = `Feeling words they picked: ${textures.join(", ")}`;
	const written = entryType === WORDS_ONLY ? "" : rawInput.trim();
	if (!written) {
		return `They wrote nothing; they only picked feeling words.\n${picked}`;
	}
	const label = entryType === "voice" ? "What they said" : "What they wrote";
	return `${label}:\n${written}\n\n${picked}`;
}

export const ownWords = ({ rawInput = "", entryType }: EntryInput): string =>
	entryType === WORDS_ONLY ? "" : rawInput;

const addedWords = (turn: RefinementTurn): string =>
	(turn.userInput ?? "").trim();

export const wroteInRefinement = (turns: readonly RefinementTurn[]): boolean =>
	turns.some((t) => addedWords(t).length > 0);

export const writtenSoFar = (
	entry: EntryInput,
	turns: readonly RefinementTurn[]
): number =>
	turns.reduce(
		(chars, t) => chars + addedWords(t).length,
		ownWords(entry).length
	);
