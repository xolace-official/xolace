import {
	type FlaggedItem,
	type ItemSuggestion,
	type ItemWords,
	type MakeItem,
	type MakeKit,
	replaceItem,
} from "./make-model";

/** Xolace's wording and the maker's own: taking it, keeping theirs, editing (#1191). */

const WORD = /[\p{L}\p{N}]+/gu;
/** The text as its bare words, spaced, so "Sam" is found in "Sam's" and not in "same". */
const bare = (text: string) =>
	` ${(text.toLowerCase().match(WORD) ?? []).join(" ")} `;

/** Who a reach out item is for, in words; undefined for any other item. */
export const slotOf = ({ action }: Pick<MakeItem, "action">) =>
	action?.kind === "reach_out" ? action.slot : undefined;

/** Whether the item still has any of the words Xolace flagged in it ("Kofi"). */
export function stillSays(
	item: ItemWords & Pick<MakeItem, "action" | "steps">,
	says: readonly string[]
): boolean {
	const text = bare(
		[
			item.name,
			item.whenToUse,
			item.howToTell,
			item.note ?? "",
			slotOf(item) ?? "",
			...item.steps,
		].join(" ")
	);
	return says.some((words) => text.includes(bare(words)));
}

/** Whether Xolace has words of its own for what it flagged. */
export const hasXolaces = ({
	action,
	howToTell,
	name,
	note,
	steps,
	whenToUse,
}: ItemSuggestion) =>
	[action, howToTell, name, note, steps, whenToUse].some(
		(words) => words !== undefined
	);

/**
 * Their own words over an item's: theirs from here on, and unread by Xolace. A
 * flag stands until the words it was for are gone, or for good when Xolace
 * didn't say which they were. The note is only ever theirs, so writing one
 * leaves who drafted the rest as it was.
 */
export function editItem(kit: MakeKit, key: string, words: ItemWords): MakeKit {
	const item = kit.items.find((i) => i.key === key);
	if (!item) {
		return kit;
	}
	const next = {
		...item,
		howToTell: words.howToTell.trim(),
		name: words.name.trim(),
		note: words.note?.trim() || undefined,
		whenToUse: words.whenToUse.trim(),
	};
	const sameWords =
		next.howToTell === item.howToTell &&
		next.name === item.name &&
		next.whenToUse === item.whenToUse;
	if (sameWords && next.note === item.note) {
		return kit;
	}
	const says = item.suggestion?.says ?? [];
	const flagged = says.length === 0 || stillSays(next, says);
	return replaceItem(kit, {
		...next,
		draftedBy: sameWords ? item.draftedBy : "maker",
		kept: flagged ? item.kept : undefined,
		suggestion: flagged ? item.suggestion : undefined,
		unread: true,
	});
}

/**
 * "Use Xolace's": its words, and a reach out slot for a name only they know. A
 * flagged word its wording left in keeps the flag, now with nothing to take.
 */
export function takeSuggestion(kit: MakeKit, key: string): MakeKit {
	const item = kit.items.find((i) => i.key === key);
	if (!item?.suggestion) {
		return kit;
	}
	const { flags, says, ...words } = item.suggestion;
	const next = { ...item, ...words };
	return replaceItem(kit, {
		...next,
		draftedBy: "xolace",
		kept: undefined,
		suggestion: stillSays(next, says) ? { flags, says } : undefined,
	});
}

/** "Keep mine": their words stay, and the save records what they still say. */
export function keepMine(kit: MakeKit, key: string): MakeKit {
	const item = kit.items.find((i) => i.key === key);
	return item ? replaceItem(kit, { ...item, kept: true }) : kit;
}

/**
 * The words the suggestion changes, theirs beside Xolace's, a line each. With
 * none from Xolace, theirs are the lines with what it flagged, or all of them.
 */
export function changedWords(item: FlaggedItem): {
	mine: string[];
	xolaces: string[];
} {
	const { suggestion } = item;
	if (!hasXolaces(suggestion)) {
		const lines = [
			item.name,
			item.whenToUse,
			item.howToTell,
			item.note ?? "",
			slotOf(item) ?? "",
			...item.steps,
		].filter((words) => words !== "");
		const flagged = lines.filter((line) =>
			suggestion.says.some((words) => bare(line).includes(bare(words)))
		);
		return { mine: flagged.length > 0 ? flagged : lines, xolaces: [] };
	}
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
	if (suggestion.note !== undefined) {
		mine.push(item.note ?? "");
		xolaces.push(suggestion.note);
	}
	const slot = slotOf(item);
	if (slot && suggestion.action?.kind === "reach_out") {
		mine.push(slot);
		xolaces.push(suggestion.action.slot);
	}
	return {
		mine: mine.filter((words) => words !== ""),
		xolaces,
	};
}
