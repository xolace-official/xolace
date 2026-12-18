import type { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import type { Reach } from "@/lib/connection/connection-model";
import { convexErrorCode } from "@/lib/convex-error-code";

/** One item as the screen shows it, read a page at a time (`memory.remember.itemsPage`). */
export type RememberItem = FunctionReturnType<
	typeof api.memory.remember.itemsPage
>["page"][number];
type Item = RememberItem;
/** The screen's frame: memory on, and the forgets to undo (`memory.remember.overview`). */
export type RememberOverview = FunctionReturnType<
	typeof api.memory.remember.overview
>;
export type ItemId = Item["id"];
export type ForgetId = RememberOverview["forgotten"][number]["id"];
/** One entry of the do-not-record list, in their words (#1081). */
export type DoNotRecordRow = FunctionReturnType<
	typeof api.memory.remember.doNotRecord
>[number];
export type DoNotRecordId = DoNotRecordRow["id"];
type Group = Item["group"];

/** The screen's groups, in the order it shows them. */
const GROUPS: readonly Group[] = [
	"people",
	"weighs",
	"helps",
	"goals",
	"coming_up",
];

export type Row = Item & { markLabel: string };
export interface Section {
	group: Group;
	rows: Row[];
	title: string;
}

/**
 * The items as the screen shows them: grouped, the empty groups left out, and the guesses
 * waiting for a check first in each group (the rest keep the order they came in).
 */
export function sectionsOf(items: readonly Item[]): Section[] {
	return GROUPS.flatMap((group) => {
		const rows = items
			.filter((i) => i.group === group)
			.map((i) => ({ ...i, markLabel: C.marks[i.mark] }));
		if (rows.length === 0) {
			return [];
		}
		return [
			{
				group,
				rows: [
					...rows.filter((r) => r.waiting),
					...rows.filter((r) => !r.waiting),
				],
				title: C.groups[group],
			},
		];
	});
}

/** Whether more items wait on the server: "more" offers them, "loading" shows them coming. */
export type More = "more" | "loading" | "done";

/** The item pages' status as the screen offers it (`usePaginatedQuery`'s, first page loaded). */
export function moreOf(
	status: "CanLoadMore" | "LoadingMore" | "Exhausted"
): More {
	switch (status) {
		case "CanLoadMore":
			return "more";
		case "LoadingMore":
			return "loading";
		default:
			return "done";
	}
}

const DAY_MS = 86_400_000;

/** Whole days left to undo a forget, rounded up, never below one. */
export const daysToUndo = (purgeAt: number, now: number): number =>
	Math.max(1, Math.ceil((purgeAt - now) / DAY_MS));

/** A forget still inside its undo window, as the screen lists it. */
export interface ForgottenRow {
	daysLeft: string;
	id: ForgetId;
	text: string;
}

/** The forgets that can still be undone, each with the days it has left. */
export const forgottenOf = (
	forgotten: RememberOverview["forgotten"],
	now: number
): ForgottenRow[] =>
	forgotten.map((f) => ({
		daysLeft: C.forgotten.daysLeft(daysToUndo(f.purgeAt, now)),
		id: f.id,
		text: f.text,
	}));

/** The items a topic forgets (#1081): the preview's, in order, less the ones unticked. */
export const chosenOf = (
	items: readonly Pick<Item, "id">[],
	unticked: ReadonlySet<ItemId>
): ItemId[] => items.map((i) => i.id).filter((id) => !unticked.has(id));

/** What a topic covers, as the preview screen shows it: each item with its mark in words. */
export interface PreviewedTopic {
	items: { id: ItemId; text: string; markLabel: string }[];
	topic: string;
}

export function topicPreviewOf(
	read: FunctionReturnType<typeof api.memory.remember.previewTopic>
): PreviewedTopic {
	return {
		items: read.items.map((i) => ({
			id: i.id,
			markLabel: C.marks[i.mark],
			text: i.text,
		})),
		topic: read.topic,
	};
}

/** The note under a topic's preview: undo is promised only when an item goes. */
export function topicNoteOf(topic: string, chosen: number): string {
	return chosen > 0
		? `${C.topic.never(topic)} ${C.topic.undo}`
		: C.topic.never(topic);
}

/** Why a topic can't be forgotten right now, or null while Xolace can be reached. */
export function reachNoteOf(reach: Reach): string | null {
	if (reach === "reachable") {
		return null;
	}
	return reach === "offline" ? C.topic.offline : C.topic.cantReach;
}

/**
 * The decline button's words: an anticipated moment Xolace checks in around says
 * declining it stops those check-ins (#1087); any other guess is just "Not right".
 */
export function declineLabelOf(item: Pick<Item, "checksIn">): string {
	return item.checksIn ? C.actions.declineCheckIns : C.actions.decline;
}

/** The confirm button's words for how many items will go. */
export function confirmLabelOf(count: number): string {
	if (count === 0) {
		return C.topic.confirm.none;
	}
	return count === 1 ? C.topic.confirm.one : C.topic.confirm.many(count);
}

/**
 * Why a screen action was refused: the words can't be kept, the item is gone, the topic
 * names nothing, or it failed.
 */
export type Refusal = "refused" | "neverLearn" | "gone" | "topic" | "failed";

/** What a toast says for each refusal. */
export const REFUSAL_COPY: Record<Refusal, string> = {
	failed: C.toast.failed,
	gone: C.toast.gone,
	neverLearn: C.toast.onNeverLearn,
	refused: C.toast.refused,
	topic: C.toast.topic,
};

export function refusalOf(error: unknown): Refusal {
	switch (convexErrorCode(error)) {
		case ERROR_CODES.memoryCorrectionRefused:
			return "refused";
		case ERROR_CODES.memoryCorrectionNeverLearn:
			return "neverLearn";
		case ERROR_CODES.memoryItemGone:
			return "gone";
		case ERROR_CODES.memoryTopicRefused:
			return "topic";
		default:
			return "failed";
	}
}
