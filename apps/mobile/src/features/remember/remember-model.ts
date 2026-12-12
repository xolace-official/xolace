import type { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { convexErrorCode } from "@/lib/convex-error-code";

/** What `memory.remember.list` returns: the screen's whole read. */
export type RememberList = FunctionReturnType<typeof api.memory.remember.list>;
type Item = RememberList["items"][number];
export type ItemId = Item["id"];
export type ForgetId = RememberList["forgotten"][number]["id"];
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
export type Section = { group: Group; title: string; rows: Row[] };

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

const DAY_MS = 86_400_000;

/** Whole days left to undo a forget, rounded up, never below one. */
export const daysToUndo = (purgeAt: number, now: number): number =>
	Math.max(1, Math.ceil((purgeAt - now) / DAY_MS));

/** A forget still inside its undo window, as the screen lists it. */
export type ForgottenRow = { id: ForgetId; text: string; daysLeft: string };

/** The forgets that can still be undone, each with the days it has left. */
export const forgottenOf = (
	forgotten: RememberList["forgotten"],
	now: number
): ForgottenRow[] =>
	forgotten.map((f) => ({
		daysLeft: C.forgotten.daysLeft(daysToUndo(f.purgeAt, now)),
		id: f.id,
		text: f.text,
	}));

/** Why a screen action was refused: the words can't be kept, the item is gone, or it failed. */
export type Refusal = "refused" | "gone" | "failed";

export function refusalOf(error: unknown): Refusal {
	switch (convexErrorCode(error)) {
		case ERROR_CODES.memoryCorrectionRefused:
			return "refused";
		case ERROR_CODES.memoryItemGone:
			return "gone";
		default:
			return "failed";
	}
}
