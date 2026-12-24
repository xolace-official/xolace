import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hiddenFor } from "./hides";
import { listedKit } from "./read";
import { mayBeNamed } from "./remix";
import { statsOf } from "./stats";

/**
 * What a maker reads of how their kit is going (#1254, #1196): Monday's rounded
 * numbers (`./statsSnapshot.ts`), and the kits made from it that are on the shelf,
 * which credit it there already. Never "didn't help", "felt worse after", a raw
 * count, or anything about who.
 */

const REMIXES_SHOWN = 20;
const REMIXES_READ = 100;

/** Kits you made shows these two under a kit. */
export const madeNumbersValidator = v.object({
	/** From 5 people: the band they fill (5, 10, 20, 50), then the nearest 10. */
	addedBand: v.optional(v.number()),
	/** How many in 10 said it helped, once 10 have answered. */
	helpedTenths: v.optional(v.number()),
});
export const howItsGoingValidator = v.object({
	...madeNumbersValidator.fields,
	/** As `addedBand`. */
	remixedBand: v.optional(v.number()),
	remixes: v.array(v.object({ id: v.id("kits"), name: v.string() })),
});

/** Someone else could have added it by now, and it wasn't taken down. */
const hasNumbers = (kit: Doc<"kits">): boolean =>
	kit.shelf !== "taken_down" &&
	(kit.linkedAt !== undefined || kit.listedAt !== undefined);

export async function numbersOf(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Infer<typeof madeNumbersValidator> | null> {
	const stats = hasNumbers(kit) ? await statsOf(ctx, kit._id) : null;
	if (!stats?.snapshot) {
		return null;
	}
	const { addedBand, helpedTenths } = stats.snapshot;
	return { addedBand, helpedTenths };
}

/** Null for a kit nobody else could have, and for one taken down. */
export async function howItsGoing(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	makerId: Id<"emotional_profiles">
): Promise<Infer<typeof howItsGoingValidator> | null> {
	if (!hasNumbers(kit)) {
		return null;
	}
	const { addedBand, helpedTenths, remixedBand } =
		(await statsOf(ctx, kit._id))?.snapshot ?? {};
	return {
		addedBand,
		helpedTenths,
		remixedBand,
		remixes: await remixesOnShelf(ctx, kit, makerId),
	};
}

/**
 * Kits others made from it, while they credit it by name (`mayBeNamed`): from a kit
 * shared by link one would say who had the link. None that a block of the maker's or
 * "Hide it from me" keeps off the shelf for them.
 */
async function remixesOnShelf(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	makerId: Id<"emotional_profiles">
) {
	if (!mayBeNamed(kit)) {
		return [];
	}
	const hidden = await hiddenFor(ctx, makerId);
	const remixes = await ctx.db
		.query("kits")
		.withIndex("by_remixOfKitId_and_shelf", (q) =>
			q.eq("remixOfKitId", kit._id).eq("shelf", "listed")
		)
		.order("desc")
		.take(REMIXES_READ);
	const shown: { id: Id<"kits">; name: string }[] = [];
	for (const remix of remixes) {
		const listed = await listedKit(ctx, remix);
		if (listed && remix.makerUserId !== makerId && !(await hidden(remix))) {
			shown.push({ id: remix._id, name: listed.version.name });
		}
		if (shown.length === REMIXES_SHOWN) {
			break;
		}
	}
	return shown;
}
