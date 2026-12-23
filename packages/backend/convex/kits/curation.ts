import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { ClientNeed } from "./read";

/**
 * What the Xolace team decides about the shelf (#1237): the needs, the order
 * and the season's pick. Admin writes it (`../admin/kitShelf.ts`); the shelf
 * and the kit maker read it.
 */

/** More than the curated list of needs will ever hold. */
const NEEDS_READ = 200;

/** Every need, hidden ones too, in the team's order. */
export async function curatedNeeds(ctx: QueryCtx): Promise<Doc<"kit_needs">[]> {
	const needs = await ctx.db.query("kit_needs").take(NEEDS_READ);
	return needs.sort((a, b) => a.order - b.order);
}

/** The needs a kit can be about, in the team's order. */
export async function activeNeeds(ctx: QueryCtx): Promise<ClientNeed[]> {
	return (await curatedNeeds(ctx))
		.filter((need) => need.active)
		.map(({ label, slug }) => ({ label, slug }));
}

export const shelfConfig = (
	ctx: QueryCtx
): Promise<Doc<"kit_shelf_config"> | null> =>
	ctx.db.query("kit_shelf_config").first();

/**
 * The kits on the shelf in the team's order, never by fit (#1192): the ones
 * they placed, lowest rank first, then the ones they haven't, oldest first.
 * Two reads, because Convex sorts a missing rank before every number.
 */
export async function* inTeamOrder(ctx: QueryCtx): AsyncGenerator<Doc<"kits">> {
	yield* ctx.db
		.query("kits")
		.withIndex("by_shelf_and_rank", (q) =>
			q.eq("shelf", "listed").gte("shelfRank", Number.NEGATIVE_INFINITY)
		);
	yield* ctx.db
		.query("kits")
		.withIndex("by_shelf_and_rank", (q) =>
			q.eq("shelf", "listed").eq("shelfRank", undefined)
		);
}
