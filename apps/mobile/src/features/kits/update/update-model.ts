import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { itemKindLabel } from "@/components/support-kit/support-kit-model";
import { KIT_UPDATE } from "./copy";

type SummaryRead = FunctionReturnType<typeof api.kits.install.updateSummary>;
export type UpdateSummary = NonNullable<SummaryRead>;
export type UpdateRow = UpdateSummary["items"][number];

export type KitUpdateState =
	| { phase: "loading" }
	/** Up to date, or its link closed since. */
	| { phase: "none" }
	| {
			phase: "ready";
			summary: UpdateSummary;
			updating: boolean;
			/** Items they edited that take the maker's words after all, by key. */
			makersFor: readonly string[];
	  };

const COUNTED = ["changed", "new", "edited", "dropped"] as const;

/** "2 changed, 1 new, 1 the maker dropped, kept for you". */
export function updateLine(items: readonly UpdateRow[]): string {
	const said = COUNTED.flatMap((change) => {
		const n = items.filter((row) => row.change === change).length;
		return n > 0 ? [KIT_UPDATE[change](n)] : [];
	});
	return said.length > 0 ? said.join(", ") : KIT_UPDATE.namesOnly;
}

/** What the update does to an item, and what it is where that's news. */
export function changeLine({ change, item, takes }: UpdateRow): string {
	if (change === "edited" && takes) {
		return takes === "new"
			? KIT_UPDATE.takes.new(itemKindLabel(item))
			: KIT_UPDATE.takes[takes];
	}
	return change === "changed" || change === "new"
		? `${KIT_UPDATE.item[change]} · ${itemKindLabel(item)}`
		: KIT_UPDATE.item[change];
}

/** Everything the maker's words say, a line each: what Update would take. */
export const makersLines = ({ item }: UpdateRow): string[] =>
	[
		item.whenToUse,
		...item.steps,
		item.howToTell,
		item.note ? `“${item.note}”` : "",
	].filter((line) => line !== "");

/** The items they chose the maker's words for, and the version that showed them. */
export interface MakersChoice {
	keys: readonly string[];
	version: number;
}

/** What they chose on this version: a newer one shows other words, so none carry over. */
export const chosenOn = (
	choice: MakersChoice | null,
	version: number
): readonly string[] => (choice?.version === version ? choice.keys : []);

export const toggled = (keys: readonly string[], key: string): string[] =>
	keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
