import type { api } from "@xolace/backend/api";
import { ERROR_CODES, KIT_LIMITS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import {
	type KitPageItem,
	knownKind,
} from "@/components/support-kit/support-kit-model";
import { convexErrorCode } from "@/lib/convex-error-code";
import { EDIT_ITEM } from "./copy";

type PageRead = FunctionReturnType<typeof api.kits.page.get>;
type OpenPage = Exclude<PageRead, { kind: "closed" }>;
export type ToolId = NonNullable<
	OpenPage["installed"]
>["tools"][number]["toolId"];

/** An item's words as they're typed: its steps one to a line. */
export interface EditedWords {
	howToTell: string;
	name: string;
	steps: string;
	whenToUse: string;
}

export type EditItemState =
	| { phase: "loading" }
	/** The kit or the item left their copy, or kits are off. */
	| { phase: "closed" }
	| { item: KitPageItem; kitId: string; phase: "ready"; saving: boolean };

/** The item on their copy, with the tool its words are kept on. */
export function itemToEdit(
	page: PageRead | undefined,
	itemKey: string
): { item: KitPageItem; toolId: ToolId } | null | undefined {
	if (page === undefined) {
		return undefined;
	}
	if (page.kind === "closed") {
		return null;
	}
	const item = page.kit.items.find((i) => i.itemKey === itemKey);
	const tool = page.installed?.tools.find((t) => t.itemKey === itemKey);
	return item && tool ? { item, toolId: tool.toolId } : null;
}

export const wordsOf = (item: KitPageItem): EditedWords => ({
	howToTell: item.howToTell,
	name: item.name,
	steps: item.steps.join("\n"),
	whenToUse: item.whenToUse,
});

/** They typed something else than it says now. */
export const isEdited = (words: EditedWords, item: KitPageItem): boolean =>
	JSON.stringify(words) !== JSON.stringify(wordsOf(item));

/** Something of Xolace's keeps its name: only the words around it are theirs to say. */
export const canRename = (item: KitPageItem): boolean =>
	["plain", "piece"].includes(knownKind(item.kind));

const stepsFrom = (steps: string): string[] =>
	steps
		.split("\n")
		.map((step) => step.trim())
		.filter((step) => step !== "");

/** What's wrong with the steps, to say under them; null when they fit. */
export function stepsProblem(steps: string): string | null {
	const lines = stepsFrom(steps);
	if (lines.length > KIT_LIMITS.stepsMax) {
		return EDIT_ITEM.steps.tooMany(KIT_LIMITS.stepsMax);
	}
	return lines.some((step) => step.length > KIT_LIMITS.stepMaxChars)
		? EDIT_ITEM.steps.tooLong
		: null;
}

export const editReady = (words: EditedWords): boolean =>
	words.name.trim() !== "" &&
	words.whenToUse.trim() !== "" &&
	stepsProblem(words.steps) === null;

/** The edit as memory's correction takes it (`memory.remember.correct`). */
export const correction = (words: EditedWords) => ({
	text: words.name.trim(),
	tool: {
		howToTell: words.howToTell.trim(),
		steps: stepsFrom(words.steps),
		whenToUse: words.whenToUse.trim(),
	},
});

/** Why the words weren't kept. */
export function editRefusal(error: unknown): string | null {
	switch (convexErrorCode(error)) {
		case ERROR_CODES.memoryCorrectionRefused:
			return EDIT_ITEM.refused;
		case ERROR_CODES.memoryCorrectionNeverLearn:
			return EDIT_ITEM.neverLearn;
		case ERROR_CODES.memoryItemGone:
			return EDIT_ITEM.closed;
		default:
			return null;
	}
}
