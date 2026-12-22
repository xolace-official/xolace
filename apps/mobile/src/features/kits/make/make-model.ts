import type { api } from "@xolace/backend/api";
import { KIT_LIMITS } from "@xolace/backend/shared";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { MAKE_KIT } from "./copy";

/**
 * A kit while it's being made (#1191): Xolace's draft, then what the maker does
 * to it. Pure, and only on this screen: nothing is kept until `kits.make.save`.
 */

type DraftResult = FunctionReturnType<typeof api.ai.kits.draft>;
export type KitDraft = Extract<DraftResult, { ok: true }>;
type DraftItem = KitDraft["draft"]["items"][number];
export type ItemSuggestion = NonNullable<DraftItem["suggestion"]>;
type SaveArgs = FunctionArgs<typeof api.kits.make.save>;
type SavedItem = SaveArgs["items"][number];
export type ItemAction = Extract<SavedItem, { kind: "plain" }>["action"];

export interface MakeItem extends DraftItem {
	action?: ItemAction;
	/** Where it's listed: their own tools, or something added from Xolace. */
	from: "yours" | "xolace";
	/** They kept their words over the suggestion. */
	kept?: boolean;
	/** The maker's words, never looked over by Xolace. */
	unread?: boolean;
}

export type FlaggedItem = MakeItem & { suggestion: ItemSuggestion };

export interface MakeKit {
	coverKey: string;
	forWhen: string;
	items: MakeItem[];
	name: string;
	needs: string[];
	/** False when Xolace never looked over the words. */
	wordsChecked: boolean;
}

export const STEPS = ["when", "pick", "words", "name"] as const;
export type MakeStep = (typeof STEPS)[number];

export function stepFrom(param: string | undefined): MakeStep {
	return STEPS.find((step) => step === param) ?? "when";
}

/** The step after this one in the walk through; null after the last. */
export function nextStep(step: MakeStep): MakeStep | null {
	return STEPS[STEPS.indexOf(step) + 1] ?? null;
}

export function kitFromDraft({ draft, wordsChecked }: KitDraft): MakeKit {
	return {
		...draft,
		items: draft.items.map((item) => ({
			...item,
			from: "yours" as const,
			// Xolace never reads what a vent or a reflection says (#1189).
			unread: item.kind === "vent" || item.kind === "reflection",
		})),
		wordsChecked,
	};
}

export const inKit = (kit: MakeKit) => kit.items.filter((item) => item.picked);

/** Items in the kit whose words Xolace would change, not yet answered. */
export const toLookAt = (kit: MakeKit) =>
	inKit(kit).filter(
		(item): item is FlaggedItem => item.suggestion !== undefined && !item.kept
	);

const keptWords = (kit: MakeKit) =>
	inKit(kit).filter((item) => item.suggestion && item.kept);

/** Where the words stand, in a line. */
export function wordsLine(kit: MakeKit): string {
	const { words } = MAKE_KIT.overview;
	if (!kit.wordsChecked) {
		return words.unchecked;
	}
	if (toLookAt(kit).length > 0) {
		return words.toLookAt;
	}
	const kept = keptWords(kit).length;
	if (kept > 0) {
		return words.kept(kept);
	}
	return inKit(kit).some((item) => item.unread) ? words.unread : words.tidy;
}

const isFull = (kit: MakeKit) => inKit(kit).length >= KIT_LIMITS.itemsMax;

export const replaceItem = (kit: MakeKit, item: MakeItem): MakeKit => ({
	...kit,
	items: kit.items.map((i) => (i.key === item.key ? item : i)),
});

/** The circle: puts an item in or takes it out. Null when the kit is full. */
export function toggleItem(kit: MakeKit, key: string): MakeKit | null {
	const item = kit.items.find((i) => i.key === key);
	if (!item) {
		return kit;
	}
	return !item.picked && isFull(kit)
		? null
		: replaceItem(kit, { ...item, picked: !item.picked });
}

/** A new item, in the kit at once. Null when the kit is full. */
export function addItem(
	kit: MakeKit,
	item: Omit<MakeItem, "picked">
): MakeKit | null {
	return isFull(kit)
		? null
		: { ...kit, items: [...kit.items, { ...item, picked: true }] };
}

export interface ItemWords {
	howToTell: string;
	name: string;
	whenToUse: string;
}

/** Add and Save stay off until what to do and when to use it have words. */
export const wordsReady = (words: ItemWords) =>
	words.name.trim() !== "" && words.whenToUse.trim() !== "";

/** Picks or unpicks a need; a fourth is ignored. */
export function toggleNeed(kit: MakeKit, slug: string): MakeKit {
	if (kit.needs.includes(slug)) {
		return { ...kit, needs: kit.needs.filter((need) => need !== slug) };
	}
	return kit.needs.length >= KIT_LIMITS.needsMax
		? kit
		: { ...kit, needs: [...kit.needs, slug] };
}

/** How many more it takes to make a kit: 0 once there are enough. */
export const stillNeeded = (kit: MakeKit) =>
	Math.max(0, KIT_LIMITS.itemsMin - inKit(kit).length);

export function footerLine(kit: MakeKit): string {
	const more = stillNeeded(kit);
	return more > 0
		? MAKE_KIT.footer.addMore(more)
		: MAKE_KIT.footer.inKit(inKit(kit).length);
}

/** The first step still missing something, and what to say; null when it can be saved. */
export function whatsMissing(
	kit: MakeKit
): { say: string; step: MakeStep } | null {
	if (kit.forWhen.trim() === "" || kit.needs.length < KIT_LIMITS.needsMin) {
		return { say: MAKE_KIT.missing.when, step: "when" };
	}
	if (stillNeeded(kit) > 0) {
		return { say: MAKE_KIT.missing.tooFew, step: "pick" };
	}
	if (!inKit(kit).every(wordsReady)) {
		return { say: MAKE_KIT.missing.pick, step: "pick" };
	}
	return kit.name.trim() === ""
		? { say: MAKE_KIT.missing.name, step: "name" }
		: null;
}

/** Whether Next or Done may leave this step. */
export function stepReady(kit: MakeKit, step: MakeStep): boolean {
	return step === "words" || whatsMissing(kit)?.step !== step;
}

function savedItem(item: MakeItem): SavedItem {
	const words = {
		draftedBy: item.draftedBy,
		howToTell: item.howToTell,
		// A flag never answered was kept too: they saved over it.
		...(item.suggestion ? { keptFlags: item.suggestion.flags } : {}),
		name: item.name,
		steps: item.steps,
		// Drafted from a tool of theirs: they keep that one, not a copy.
		...(item.toolId ? { toolId: item.toolId } : {}),
		whenToUse: item.whenToUse,
	};
	switch (item.kind) {
		case "plain":
			return {
				...words,
				...(item.action ? { action: item.action } : {}),
				kind: item.kind,
			};
		case "vent":
		case "reflection":
			return { ...words, kind: item.kind };
		default:
			return { ...words, contentKey: item.contentKey ?? "", kind: item.kind };
	}
}

/** Midnight where they are: whose check-ins count as today's. */
function startOfToday(at: number): number {
	const day = new Date(at);
	day.setHours(0, 0, 0, 0);
	return day.getTime();
}

export function saveArgs(
	kit: MakeKit,
	{ now, prompted }: { now: number; prompted: boolean }
): SaveArgs {
	return {
		coverKey: kit.coverKey,
		forWhen: kit.forWhen,
		from: "tools",
		items: inKit(kit).map(savedItem),
		name: kit.name,
		needs: kit.needs,
		prompted,
		todayStartsAt: startOfToday(now),
	};
}
