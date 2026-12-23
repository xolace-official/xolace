import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** What a remix of this kit keeps as the kits it goes back to (`ancestorKitIds`). */
export const ancestorsWith = (original: Doc<"kits">): Id<"kits">[] => [
	original._id,
	...(original.ancestorKitIds ?? []),
];

/**
 * The kits this one was remixed from, however far back, nearest first. One that
 * was deleted is passed over: only its maker ever had it, and what came before
 * it still counts.
 */
export async function* ancestorsOf(
	ctx: QueryCtx,
	kit: Doc<"kits">
): AsyncGenerator<Doc<"kits">> {
	for (const id of kit.ancestorKitIds ?? []) {
		const ancestor = await ctx.db.get("kits", id);
		if (ancestor) {
			yield ancestor;
		}
	}
}
