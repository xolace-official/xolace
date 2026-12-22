import {
	type FlaggedItem,
	type ItemSuggestion,
	type ItemWords,
	type MakeItem,
	type MakeKit,
	replaceItem,
} from "./make-model";

/** Xolace's wording and the maker's own: taking it, keeping theirs, editing (#1191). */

const WORD = /[\p{L}\p{N}']+/gu;
const wordsIn = (text: string) => text.toLowerCase().match(WORD) ?? [];
/** Shorter words ("my", "I'm") say nothing about who or what was flagged. */
const TELLING_CHARS = 4;

/**
 * Whether the new words still say what was flagged: any telling word the
 * suggestion took out ("Kofi") that's still there. So changing how you can tell
 * it worked leaves the flag, and writing Kofi out of it clears it.
 */
function stillFlagged(
	item: MakeItem,
	suggestion: ItemSuggestion,
	words: ItemWords
): boolean {
	const now = new Set(
		wordsIn([words.name, words.whenToUse, words.howToTell].join(" "))
	);
	const pairs = [
		[item.name, suggestion.name],
		[item.whenToUse, suggestion.whenToUse],
		[item.howToTell, suggestion.howToTell],
	] as const;
	// Steps aren't edited here, so a flag on them stands.
	return (
		suggestion.steps !== undefined ||
		pairs.some(([mine, theirs]) => {
			const kept = new Set(wordsIn(theirs ?? mine));
			return wordsIn(mine).some(
				(word) =>
					word.length >= TELLING_CHARS && !kept.has(word) && now.has(word)
			);
		})
	);
}

/** Their own words over an item's: theirs from here on. */
export function editItem(kit: MakeKit, key: string, words: ItemWords): MakeKit {
	const item = kit.items.find((i) => i.key === key);
	if (!item) {
		return kit;
	}
	const flagged = item.suggestion && stillFlagged(item, item.suggestion, words);
	return replaceItem(kit, {
		...item,
		draftedBy: "maker",
		howToTell: words.howToTell.trim(),
		kept: flagged ? item.kept : undefined,
		name: words.name.trim(),
		suggestion: flagged ? item.suggestion : undefined,
		whenToUse: words.whenToUse.trim(),
	});
}

/** "Use Xolace's": its words, and a reach out slot for a name only they know. */
export function takeSuggestion(kit: MakeKit, key: string): MakeKit {
	const item = kit.items.find((i) => i.key === key);
	if (!item?.suggestion) {
		return kit;
	}
	const { flags: _, ...words } = item.suggestion;
	return replaceItem(kit, {
		...item,
		...words,
		draftedBy: "xolace",
		kept: undefined,
		suggestion: undefined,
	});
}

/** "Keep mine": their words stay, and the save records what they still say. */
export function keepMine(kit: MakeKit, key: string): MakeKit {
	const item = kit.items.find((i) => i.key === key);
	return item ? replaceItem(kit, { ...item, kept: true }) : kit;
}

/** The words the suggestion changes, theirs beside Xolace's, a line each. */
export function changedWords(item: FlaggedItem): {
	mine: string[];
	xolaces: string[];
} {
	const { suggestion } = item;
	const mine: string[] = [];
	const xolaces: string[] = [];
	for (const field of ["name", "whenToUse", "howToTell"] as const) {
		const theirs = suggestion[field];
		if (theirs !== undefined) {
			mine.push(item[field]);
			xolaces.push(theirs);
		}
	}
	if (suggestion.steps) {
		mine.push(...item.steps);
		xolaces.push(...suggestion.steps);
	}
	return {
		mine: mine.filter((words) => words !== ""),
		xolaces,
	};
}
