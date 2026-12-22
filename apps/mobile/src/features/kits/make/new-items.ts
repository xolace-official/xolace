import { KIT_LIMITS } from "@xolace/backend/shared";
import { MAKE_KIT } from "./copy";
import type { ItemWords, MakeItem } from "./make-model";

/** What the maker can add besides their own step. */
export type AddableContent = "exercise" | "read" | "xolacer" | "piece";

export const addableContent = (param: string | undefined): AddableContent =>
	param === "read" || param === "xolacer" || param === "piece"
		? param
		: "exercise";

type NewItem = Omit<MakeItem, "key" | "picked">;

const NEW_ITEM = { draftedBy: "xolace", from: "xolace", steps: [] } as const;

export function contentItem(
	kind: AddableContent,
	content: { key: string; name: string }
): NewItem {
	const { howToTell, whenToUse } = MAKE_KIT.defaults[kind];
	return {
		...NEW_ITEM,
		contentKey: content.key,
		howToTell,
		kind,
		name: content.name.slice(0, KIT_LIMITS.itemFieldMaxChars),
		steps: [],
		whenToUse,
	};
}

export function openingItem(kind: "vent" | "reflection"): NewItem {
	return { ...NEW_ITEM, ...MAKE_KIT.defaults[kind], kind, steps: [] };
}

export function ownItem(words: ItemWords): NewItem {
	const note = words.note?.trim();
	return {
		draftedBy: "maker",
		from: "yours",
		howToTell: words.howToTell.trim(),
		kind: "plain",
		name: words.name.trim(),
		...(note ? { note } : {}),
		steps: [],
		unread: true,
		whenToUse: words.whenToUse.trim(),
	};
}

/** "let_it_land" as a name: exercises keep a key for a title. */
export function exerciseName(title: string): string {
	const words = title.replaceAll("_", " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}
