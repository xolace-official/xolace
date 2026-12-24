import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { NOBODY, snapshotOf, statsOf } from "../kits/stats";
import { roundedNumbers } from "../kits/validators";
import { staffItemNamed } from "./kitView";

/**
 * The raw split of a kit's numbers (#1254, #1217), for staff alone and never who, beside
 * the rounded ones its maker sees, which are what a partner may be told.
 */
export const staffStatsValidator = v.object({
	added: v.number(),
	answered: v.number(),
	heavier: v.number(),
	/** Most people first; `item` unset when staff may not read its name. */
	heavierItems: v.array(
		v.object({
			item: v.optional(v.string()),
			itemKey: v.string(),
			people: v.number(),
		})
	),
	helped: v.number(),
	notHelped: v.number(),
	remixed: v.number(),
	/** As of its Monday; unset until there's any to show. */
	shown: v.optional(v.object({ ...roundedNumbers, asOf: v.number() })),
});

export async function staffStats(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Infer<typeof staffStatsValidator>> {
	const stats = await statsOf(ctx, kit._id);
	const snapshot = await snapshotOf(ctx, kit._id);
	const { added, answered, heavier, helped, notHelped, remixed } =
		stats ?? NOBODY;
	const heavierItems: Infer<typeof staffStatsValidator>["heavierItems"] = [];
	for (const { itemKey, people } of stats?.heavierItems ?? []) {
		const item = await staffItemNamed(ctx, kit, itemKey);
		heavierItems.push({ ...(item ? { item } : {}), itemKey, people });
	}
	return {
		added,
		answered,
		heavier,
		heavierItems: heavierItems.sort((a, b) => b.people - a.people),
		helped,
		notHelped,
		remixed,
		shown: snapshot
			? {
					addedBand: snapshot.addedBand,
					asOf: snapshot.asOf,
					helpedTenths: snapshot.helpedTenths,
					remixedBand: snapshot.remixedBand,
				}
			: undefined,
	};
}
