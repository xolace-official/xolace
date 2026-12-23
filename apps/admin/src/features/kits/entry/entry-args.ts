import type { api } from "@xolace/backend/api";
import { KIT_LIMITS } from "@xolace/backend/shared";
import type { FunctionArgs } from "convex/server";
import { needsProblem } from "../shelf-model";
import type { Content, EntryKind, ItemDraft, KitDraft } from "./entry-model";

/** What a typed kit still lacks, and what `admin.kitEntry` is sent for it (#1246). */

type Entry = FunctionArgs<typeof api.admin.kitEntry.enter>;
type EntryItem = Entry["items"][number];

const isKeyed = (kind: EntryKind): kind is keyof Content =>
	kind === "exercise" ||
	kind === "read" ||
	kind === "track" ||
	kind === "xolacer";

/** What an item of this kind can open; null when it opens nothing picked. */
export const contentFor = (kind: EntryKind, content: Content) =>
	isKeyed(kind) ? content[kind] : null;

const linesOf = (steps: string) =>
	steps
		.split("\n")
		.map((step) => step.trim())
		.filter(Boolean);

function itemProblem(item: ItemDraft, content: Content): string | null {
	const options = contentFor(item.kind, content);
	const steps = linesOf(item.steps);
	const does = item.kind === "plain" ? item.action : "none";
	if (options && !options.some(({ key }) => key === item.contentKey)) {
		return "pick what it opens.";
	}
	if (!item.name.trim()) {
		return "give it a name.";
	}
	if (!item.whenToUse.trim()) {
		return "say when to use it.";
	}
	if (does === "timer" && !Number(item.minutes)) {
		return "say how many minutes the timer runs.";
	}
	if (does === "reach_out" && !item.slot.trim()) {
		return "say who to reach out to.";
	}
	if (steps.length > KIT_LIMITS.stepsMax) {
		return `keep it to ${KIT_LIMITS.stepsMax} steps.`;
	}
	return steps.some((step) => step.length > KIT_LIMITS.stepMaxChars)
		? `keep each step under ${KIT_LIMITS.stepMaxChars} characters.`
		: null;
}

function partnerProblem({ maker, partner }: KitDraft): string | null {
	if (maker === "team") {
		return null;
	}
	const name = partner.name.trim();
	if (!name) {
		return "Give the partner's name.";
	}
	if (!partner.approvedOn) {
		return `Give the day ${name} approved this wording.`;
	}
	return partner.keptAt.trim() ? null : "Say where the approval is kept.";
}

/** The first thing to put right before it can be sent; the server checks it all again. */
export function problemIn(draft: KitDraft, content: Content): string | null {
	if (!draft.name.trim()) {
		return "Give the kit a name.";
	}
	if (!draft.forWhen.trim()) {
		return "Say what it's for.";
	}
	const kitProblem = partnerProblem(draft) ?? needsProblem(draft.needs);
	if (kitProblem) {
		return kitProblem;
	}
	for (const [at, item] of draft.items.entries()) {
		const problem = itemProblem(item, content);
		if (problem) {
			return `Item ${at + 1}: ${problem}`;
		}
	}
	return null;
}

function actionOf(item: ItemDraft) {
	switch (item.action) {
		case "timer":
			return { kind: "timer" as const, minutes: Number(item.minutes) };
		case "reach_out":
			return { kind: "reach_out" as const, slot: item.slot.trim() };
		default:
			return;
	}
}

function toItem(item: ItemDraft): EntryItem {
	const { itemKey, kind } = item;
	const note = item.note.trim();
	const words = {
		draftedBy: "maker" as const,
		howToTell: item.howToTell.trim(),
		...(itemKey ? { itemKey } : {}),
		name: item.name.trim(),
		...(note ? { note } : {}),
		steps: linesOf(item.steps),
		whenToUse: item.whenToUse.trim(),
	};
	if (isKeyed(kind)) {
		return { ...words, contentKey: item.contentKey, kind };
	}
	if (kind !== "plain") {
		return { ...words, kind };
	}
	const action = actionOf(item);
	return { ...words, ...(action ? { action } : {}), kind };
}

/** What `enter` and `enterVersion` both take. */
export function toEntry(draft: KitDraft): Entry {
	const { partner } = draft;
	return {
		coverKey: draft.coverKey,
		forWhen: draft.forWhen.trim(),
		items: draft.items.map(toItem),
		name: draft.name.trim(),
		needs: draft.needs,
		...(draft.maker === "partner"
			? {
					partner: {
						approvedOn: partner.approvedOn,
						keptAt: partner.keptAt.trim(),
						name: partner.name.trim(),
						timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
					},
				}
			: {}),
	};
}
