import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { makerLine } from "../shelf-model";

/** The Kits list and a kit's page, as `admin.kits` sends them (#1244). */
export type KitRow = FunctionReturnType<
	typeof api.admin.kits.list
>["kits"][number];
export type StaffKit = NonNullable<
	FunctionReturnType<typeof api.admin.kits.get>
>;

/** Where a kit stands, by the state its maker sees too (`kits/mine.ts`). */
const STATE: Record<string, string> = {
	appeal: "Appeal in review",
	changes_asked: "Changes asked for",
	delisted: "Delisted",
	in_review: "In review",
	link_only: "Shared by link",
	listed: "On the shelf",
	none: "Shared no more",
	rejected: "Rejected",
	taken_back: "Taken back from review",
	taken_down: "Taken down",
	update_in_review: "On the shelf, new version in review",
	withdrawn: "Withdrawn",
};

export const stateLabel = (state: string) => STATE[state] ?? state;

/** As many as `admin.kits.get` sends. */
const TAKEN_BACK_SENT = 50;

export const takenBackLabel = (times: number) =>
	times === 1
		? "Taken back by its maker once"
		: `Taken back by its maker ${times}${times === TAKEN_BACK_SENT ? " or more" : ""} times`;

const SPACES = /\s+/;

/** The kits whose name or maker holds every word typed. */
export function kitsMatching(kits: readonly KitRow[], typed: string): KitRow[] {
	const words = typed.toLowerCase().split(SPACES).filter(Boolean);
	return kits.filter((kit) => {
		const text = `${kit.name} ${makerLine(kit)}`.toLowerCase();
		return words.every((word) => text.includes(word));
	});
}
