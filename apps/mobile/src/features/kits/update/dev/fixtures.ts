import { TEAM_KIT } from "../../dev/fixtures";
import type { UpdateRow, UpdateSummary } from "../update-model";

const CHANGES = ["changed", "changed", "new", "edited", "dropped"] as const;

/** One of each change, in a kit shared by link. */
export const SUMMARY: UpdateSummary = {
	items: CHANGES.flatMap((change, i): UpdateRow[] => {
		const item = TEAM_KIT.items[i % TEAM_KIT.items.length];
		return item
			? [
					{
						change,
						item: { ...item, itemKey: `u${i}` },
						...(change === "edited" ? { takes: "new" as const } : {}),
					},
				]
			: [];
	}),
	linkOnly: true,
	name: TEAM_KIT.name,
	version: 2,
};
