import type { api } from "@xolace/backend/api";
import { KIT_LIMITS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";

/** What the Shelf screen edits, as `admin.kitShelf.get` sends it (#1237). */
export type Shelf = FunctionReturnType<typeof api.admin.kitShelf.get>;
export type ShelfKit = Shelf["kits"][number];
export type Need = Shelf["needs"][number];
export type SeasonKit = Shelf["season"]["kits"][number];
/** Who set something last, and when. */
export type Change = NonNullable<Shelf["orderChange"]>;

const MAKER_TYPE = {
	partner: "Partner",
	team: "Xolace team",
	user: "Student",
	xolacer: "Xolacer",
} as const satisfies Record<ShelfKit["makerType"], string>;

/** "Student · Efua, KNUST": who made a kit, as its credit says it. */
export function makerLine({
	credit,
	makerType,
}: Pick<ShelfKit, "credit" | "makerType">): string {
	const type = MAKER_TYPE[makerType];
	switch (credit?.kind) {
		case "person":
			return `${type} · ${[credit.firstName, credit.campus].filter(Boolean).join(", ")}`;
		case "partner":
			return `${type} · ${credit.name}`;
		case "former":
			return `${type} · a former maker`;
		default:
			return type;
	}
}

/**
 * Rows in the order being edited, on top of what the server has now: one that
 * left meanwhile is gone, and one that joined goes last, as the save does it.
 */
export function inDraftOrder<T>(
	rows: readonly T[],
	draft: readonly string[] | null,
	idOf: (row: T) => string
): T[] {
	if (!draft) {
		return [...rows];
	}
	const byId = new Map(rows.map((row) => [idOf(row), row]));
	const placed = new Set(draft);
	return [
		...draft.flatMap((id) => byId.get(id) ?? []),
		...rows.filter((row) => !placed.has(idOf(row))),
	];
}

export const sameOrder = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((id, i) => id === b[i]);

/** The needs a kit can be put under: the shelf's, and hidden ones it already has. */
export const needsToPick = (
	kit: Pick<ShelfKit, "needs">,
	needs: readonly Need[]
): Need[] =>
	needs.filter((need) => need.active || kit.needs.includes(need.slug));

/** A need as staff read it: a hidden one says so. */
export const needLabel = (need: { hidden?: boolean; label: string }): string =>
	need.hidden ? `${need.label} (hidden)` : need.label;

/** Why these needs can't be saved for a kit, or null when they can. */
export function needsProblem(slugs: readonly string[]): string | null {
	const { needsMax, needsMin } = KIT_LIMITS;
	return slugs.length < needsMin || slugs.length > needsMax
		? `Pick ${needsMin} to ${needsMax} needs.`
		: null;
}
