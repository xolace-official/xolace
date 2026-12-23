import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import {
	type FlaggedItem,
	type ItemWords,
	type MakeItem,
	type MakeKit,
	replaceItem,
	toLookAt,
} from "../make/make-model";
import {
	changedWords,
	hasXolaces,
	slotOf,
	stillSays,
	takeSuggestion,
} from "../make/wording";

/**
 * The words of a kit on its way to the shelf (#1244) that only its maker would
 * understand: each to take Xolace's for or write over, none to keep. The server
 * reads them all again as it's sent.
 */

export type Wording = Extract<
	FunctionReturnType<typeof api.kits.review.wording>,
	{ ok: true }
>["wording"];

/** The kit's own two lines, beside its items. */
const LINES = ["name", "forWhen"] as const;
export type LineKey = (typeof LINES)[number];
const isLine = (key: string): key is LineKey =>
	(LINES as readonly string[]).includes(key);

/** One of them that must change: what it said, and Xolace's words for it. */
interface FlaggedLine {
	was: string;
	xolaces?: string;
}

/** The kit in hand, with what's flagged on its items and its two lines. */
export interface ShelfKit {
	kit: MakeKit;
	lines: Partial<Record<LineKey, FlaggedLine>>;
}

export function shelfKit(kit: MakeKit, wording?: Wording): ShelfKit {
	const suggested = new Map(
		wording?.items.map(({ itemKey, suggestion }) => [itemKey, suggestion])
	);
	const lines: ShelfKit["lines"] = {};
	for (const key of LINES) {
		if (wording?.[key]) {
			lines[key] = { was: kit[key], xolaces: wording[key].xolaces };
		}
	}
	return {
		kit: {
			...kit,
			items: kit.items.map((item) => ({
				...item,
				suggestion: suggested.get(item.itemKey ?? ""),
			})),
		},
		lines,
	};
}

/** A part to change, as its card draws it. */
export interface ToChange {
	/** The item, for its icon and name; absent for the kit's own lines. */
	item?: FlaggedItem;
	key: string;
	mine: string[];
	/** Xolace's words to take; empty when there are none, and it's edited. */
	xolaces: string[];
}

const lineToChange = (
	{ kit, lines }: ShelfKit,
	key: LineKey
): ToChange | null => {
	const flagged = lines[key];
	return flagged && kit[key].trim() === flagged.was.trim()
		? {
				key,
				mine: [kit[key]],
				xolaces: flagged.xolaces ? [flagged.xolaces] : [],
			}
		: null;
};

/** Every part still to change: none may stay as it is on the shelf. */
export const toChange = (shelf: ShelfKit): ToChange[] => [
	...LINES.flatMap((key) => lineToChange(shelf, key) ?? []),
	...toLookAt(shelf.kit).map((item) => ({
		item,
		key: item.key,
		...changedWords(item),
	})),
];

/** "Use Xolace's" on one part. */
export function takeXolaces(shelf: ShelfKit, key: string): ShelfKit {
	if (!isLine(key)) {
		return { ...shelf, kit: takeSuggestion(shelf.kit, key) };
	}
	const xolaces = shelf.lines[key]?.xolaces;
	return xolaces ? { ...shelf, kit: { ...shelf.kit, [key]: xolaces } } : shelf;
}

/**
 * Whether an item's name stays Xolace's. It names its own content, but someone
 * can have renamed their copy: a name that may hold what must change is theirs.
 */
export const nameIsFixed = ({ kind, name, suggestion }: FlaggedItem) =>
	kind !== "plain" &&
	kind !== "piece" &&
	suggestion.says.length > 0 &&
	!stillSays(
		{ howToTell: "", name, steps: [], whenToUse: "" },
		suggestion.says
	);

/** A part as its form holds it: a line of the kit's is only a `name`. */
export interface PartWords extends ItemWords {
	/** Who a reach out is for; undefined for any other item. */
	slot?: string;
	steps: string[];
}

export function wordsOf({ kit }: ShelfKit, key: string): PartWords {
	const item = kit.items.find((i) => i.key === key);
	return {
		howToTell: item?.howToTell ?? "",
		name: isLine(key) ? kit[key] : (item?.name ?? ""),
		note: item?.note ?? "",
		slot: item && slotOf(item),
		steps: item?.steps ?? [],
		whenToUse: item?.whenToUse ?? "",
	};
}

/** Save stays off while a part has nothing where it needs words. */
export const partReady = (
	key: string,
	{ name, slot, whenToUse }: PartWords
): boolean =>
	name.trim() !== "" &&
	slot?.trim() !== "" &&
	(isLine(key) || whenToUse.trim() !== "");

const said = (item: MakeItem) =>
	JSON.stringify([
		item.name,
		item.whenToUse,
		item.howToTell,
		item.note ?? "",
		slotOf(item),
		item.steps,
	]);

/**
 * Their own words over a part. An item's flag goes once its words changed and
 * none of what Xolace pointed at is left in it.
 */
export function rewrite(
	shelf: ShelfKit,
	key: string,
	words: Partial<PartWords> & { name: string }
): ShelfKit {
	const { kit } = shelf;
	if (isLine(key)) {
		return { ...shelf, kit: { ...kit, [key]: words.name.trim() } };
	}
	const item = kit.items.find((i) => i.key === key);
	if (!item) {
		return shelf;
	}
	const slot = words.slot?.trim();
	const next: MakeItem = {
		...item,
		...(slot && slotOf(item) !== undefined
			? { action: { kind: "reach_out", slot } }
			: {}),
		howToTell: (words.howToTell ?? item.howToTell).trim(),
		name: words.name.trim(),
		note: (words.note ?? item.note ?? "").trim() || undefined,
		steps: (words.steps ?? item.steps)
			.map((step) => step.trim())
			.filter((step) => step !== ""),
		whenToUse: (words.whenToUse ?? item.whenToUse).trim(),
	};
	if (said(next) === said(item)) {
		return shelf;
	}
	return {
		...shelf,
		kit: replaceItem(kit, {
			...next,
			draftedBy: "maker",
			suggestion: stillSays(next, item.suggestion?.says ?? [])
				? item.suggestion
				: undefined,
		}),
	};
}

/** Whether a part has words of Xolace's to take. */
export const canTake = ({ item, xolaces }: ToChange): boolean =>
	item ? hasXolaces(item.suggestion) : xolaces.length > 0;
