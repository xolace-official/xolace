import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireSignedIn } from "../lib/auth";
import { queryNowArg } from "../lib/queryClock";
import { type KitCard, kitCard, listedKit } from "./read";
import { kitsEnabled } from "./switch";
import { kitCardValidator } from "./validators";

/** How many kits Explore's section shows. */
export const SECTION_SIZE = 10;

/**
 * The kits in Explore's section: the season's pick in the team's order, or,
 * with no pick, the shelf in the team's order. Never ordered by fit (#1192).
 */
async function sectionKits(
	ctx: QueryCtx,
	config: Doc<"kit_shelf_config">
): Promise<KitCard[]> {
	const cards: KitCard[] = [];
	/** Adds the kit's card if it's on the shelf; false once the section is full. */
	const add = async (kit: Doc<"kits"> | null): Promise<boolean> => {
		if (cards.length === SECTION_SIZE) {
			return false;
		}
		const listed = await listedKit(ctx, kit);
		if (listed) {
			cards.push(await kitCard(ctx, listed.kit, listed.version));
		}
		return true;
	};
	if (config.seasonPick.length > 0) {
		for (const id of config.seasonPick) {
			if (!(await add(await ctx.db.get("kits", id)))) {
				break;
			}
		}
		return cards;
	}
	// Ranked kits first, lowest rank first; unranked ones after (Convex sorts a
	// missing field before every number, so they're read on their own).
	for await (const kit of ctx.db
		.query("kits")
		.withIndex("by_shelf_and_rank", (q) =>
			q.eq("shelf", "listed").gte("shelfRank", Number.NEGATIVE_INFINITY)
		)) {
		if (!(await add(kit))) {
			return cards;
		}
	}
	for await (const kit of ctx.db
		.query("kits")
		.withIndex("by_shelf_and_rank", (q) =>
			q.eq("shelf", "listed").eq("shelfRank", undefined)
		)) {
		if (!(await add(kit))) {
			return cards;
		}
	}
	return cards;
}

/**
 * Explore's "Kits for exam season" section: the team's title and line and up
 * to ten kit cards. Null hides it: kits switched off, no section set, or no
 * kit on the shelf. `now` is for the season's rails to come; nothing reads it
 * yet.
 */
export const section = query({
	args: { now: queryNowArg },
	handler: async (ctx) => {
		await requireSignedIn(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const config = await ctx.db.query("kit_shelf_config").first();
		if (!config) {
			return null;
		}
		const kits = await sectionKits(ctx, config);
		if (kits.length === 0) {
			return null;
		}
		return { kits, line: config.line, title: config.title };
	},
	returns: v.union(
		v.null(),
		v.object({
			kits: v.array(kitCardValidator),
			line: v.string(),
			title: v.string(),
		})
	),
});
