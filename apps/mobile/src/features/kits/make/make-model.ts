import type { api } from "@xolace/backend/api";
import { KIT_COVER_KEYS, KIT_LIMITS } from "@xolace/backend/shared";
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
/** The three ways to make a kit: from their tools, from scratch, or a remix. */
type MadeFrom = SaveArgs["from"];
/** Every way into the maker: making one, or changing one they made (#1243). */
export type MakeFrom = MadeFrom | "edit";
export type ItemAction = Extract<SavedItem, { kind: "plain" }>["action"];

export const makeFrom = (param: string | undefined): MakeFrom =>
	param === "scratch" || param === "remix" || param === "edit"
		? param
		: "tools";

export interface MakeItem extends DraftItem {
	action?: ItemAction;
	/** Where it's listed: their own, from the kit remixed, or from Xolace. */
	from: "yours" | "kit" | "xolace";
	/** Its key in the kit being changed, which people's copies follow, or in the one being remixed. */
	itemKey?: string;
	/** They kept their words over the suggestion. */
	kept?: boolean;
	/** Why it helped them: shown with the item, and never kept as a tool's words. */
	note?: string;
	/** The maker's words, never looked over by Xolace. */
	unread?: boolean;
}

export type FlaggedItem = MakeItem & { suggestion: ItemSuggestion };

export interface MakeKit {
	coverKey: string;
	/** Changing a kit that's off the shelf until it's fixed (#1247). */
	delisted?: true;
	/** The "for when…" line the draft came with: only one they wrote since is checked. */
	draftedForWhen: string;
	forWhen: string;
	from: MakeFrom;
	items: MakeItem[];
	name: string;
	needs: string[];
	/** Changing a kit that's on the shelf: only a review gets it to anyone else (#1245). */
	onShelf?: true;
	/** Changing a kit: the version it started from, which the save names. */
	versionId?: string;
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

/** From scratch, before anything is in it: they say when it's for first. */
export const BLANK_KIT: MakeKit = {
	coverKey: KIT_COVER_KEYS[0],
	draftedForWhen: "",
	forWhen: "",
	from: "scratch",
	items: [],
	name: "",
	needs: [],
	wordsChecked: false,
};

/** How they can tell, for what Xolace put in without saying (`MAKE_KIT.defaults`). */
const defaultHowToTell = (kind: string): string =>
	Object.hasOwn(MAKE_KIT.defaults, kind)
		? MAKE_KIT.defaults[kind as keyof typeof MAKE_KIT.defaults].howToTell
		: "";

function listedUnder(item: DraftItem, from: MakeFrom): MakeItem["from"] {
	if (from === "remix") {
		return "kit";
	}
	return item.draftedBy === "xolace" ? "xolace" : "yours";
}

export function kitFromDraft(
	{ draft, wordsChecked }: KitDraft,
	from: MakeFrom = "tools"
): MakeKit {
	return {
		...draft,
		draftedForWhen: draft.forWhen,
		from,
		items: draft.items.map((item) => ({
			...item,
			from: listedUnder(item, from),
			// The server finds what's taken down later by it (#1248).
			...(from === "remix" ? { itemKey: item.key } : {}),
			howToTell:
				item.howToTell ||
				(item.draftedBy === "xolace" ? defaultHowToTell(item.kind) : ""),
			// The draft leaves these out: no one has looked over their words yet.
			unread: item.kind === "vent" || item.kind === "reflection",
		})),
		wordsChecked,
	};
}

/**
 * Whether their "for when…" line must be checked for a crisis before saving:
 * they wrote it since the draft. From scratch the draft already checked it, and
 * a line Xolace or the original's maker wrote isn't theirs to be asked about.
 */
export const lineToCheck = (kit: MakeKit): boolean =>
	kit.forWhen.trim() !== kit.draftedForWhen.trim();

export const inKit = (kit: MakeKit) => kit.items.filter((item) => item.picked);

/** Items in the kit whose words Xolace would change, not yet answered. */
export const toLookAt = (kit: MakeKit) =>
	inKit(kit).filter(
		(item): item is FlaggedItem => item.suggestion !== undefined && !item.kept
	);

const keptWords = (kit: MakeKit) =>
	inKit(kit).filter((item) => item.suggestion && item.kept);

/** What the overview says over the kit: how it came to be, or what saving does. */
export function overviewLine({
	delisted,
	from,
	onShelf,
	wordsChecked,
}: MakeKit): string {
	const { drafted, undrafted } = MAKE_KIT.overview;
	if (delisted) {
		return undrafted.editDelisted;
	}
	if (onShelf) {
		return undrafted.editOnShelf;
	}
	return (wordsChecked ? drafted : undrafted)[from];
}

/** Where the words stand, in a line. */
export function wordsLine(kit: MakeKit): string {
	const { words } = MAKE_KIT.overview;
	if (kit.from === "edit") {
		return kit.onShelf ? words.editOnShelf : words.edit;
	}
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
	note?: string;
	whenToUse: string;
}

/** Add and Save stay off until what to do and when to use it have words. */
export const wordsReady = (words: ItemWords) =>
	words.name.trim() !== "" && words.whenToUse.trim() !== "";

/** Nothing in it was changed. */
export const isSameWords = (one: ItemWords, other: ItemWords) =>
	one.name === other.name &&
	one.whenToUse === other.whenToUse &&
	one.howToTell === other.howToTell &&
	(one.note ?? "") === (other.note ?? "");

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
	const noNeeds = kit.from !== "edit" && kit.needs.length < KIT_LIMITS.needsMin;
	if (kit.forWhen.trim() === "" || noNeeds) {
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

export function savedItem(item: MakeItem): SavedItem {
	// On a kit being changed, the server keeps an item's old flags with its old words.
	const keptFlags = item.suggestion?.flags;
	const words = {
		draftedBy: item.draftedBy,
		howToTell: item.howToTell,
		// A flag never answered was kept too: they saved over it.
		...(item.itemKey ? { itemKey: item.itemKey } : {}),
		...(keptFlags ? { keptFlags } : {}),
		name: item.name,
		...(item.note ? { note: item.note } : {}),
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
	{
		from,
		now,
		prompted,
		remixOfKitId,
	}: {
		from: MadeFrom;
		now: number;
		prompted: boolean;
		remixOfKitId?: string;
	}
): SaveArgs {
	return {
		coverKey: kit.coverKey,
		forWhen: kit.forWhen,
		from,
		items: inKit(kit).map(savedItem),
		name: kit.name,
		needs: kit.needs,
		prompted,
		...(remixOfKitId ? { remixOfKitId } : {}),
		todayStartsAt: startOfToday(now),
	};
}
