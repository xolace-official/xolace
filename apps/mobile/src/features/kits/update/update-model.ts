import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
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
			useMakersFor: readonly string[];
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

/** Everything the maker's words say, a line each: what Update would take. */
export const makersLines = ({ item }: UpdateRow): string[] =>
	[
		item.whenToUse,
		...item.steps,
		item.howToTell,
		item.note ? `“${item.note}”` : "",
	].filter((line) => line !== "");

export const toggled = (keys: readonly string[], key: string): string[] =>
	keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
