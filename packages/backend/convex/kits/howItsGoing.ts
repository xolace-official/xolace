import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hiddenFor } from "./hides";
import { listedKit } from "./read";
import { mayBeNamed } from "./remix";
import { snapshotOf } from "./stats";
import { roundedNumbers } from "./validators";

/**
 * What a maker reads of how their kit is going (#1254, #1196): Monday's rounded
 * numbers (`./statsSnapshot.ts`), and the kits made from it that are on the shelf,
 * which credit it there already. Never "didn't help", "felt worse after", a raw
 * count, or anything about who. Nothing here reads `kit_stats` (`./stats.ts`).
 */

const REMIXES_SHOWN = 20;

/** Kits you made shows these two under a kit. */
export const madeNumbersValidator = v.object({
	addedBand: roundedNumbers.addedBand,
	helpedTenths: roundedNumbers.helpedTenths,
});
export const howItsGoingValidator = v.object({
	...roundedNumbers,
	remixes: v.array(v.object({ id: v.id("kits"), name: v.string() })),
});

/** Someone else could have added it by now, and it wasn't taken down. */
const hasNumbers = (kit: Doc<"kits">): boolean =>
	kit.shelf !== "taken_down" &&
	(kit.linkedAt !== undefined || kit.listedAt !== undefined);

/** `{}` for nobody as for a few: telling them apart would say when the first one came. */
export async function numbersOf(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Infer<typeof madeNumbersValidator> | null> {
	if (!hasNumbers(kit)) {
		return null;
	}
	const { addedBand, helpedTenths } = (await snapshotOf(ctx, kit._id)) ?? {};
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
		(await snapshotOf(ctx, kit._id)) ?? {};
	return {
		addedBand,
		helpedTenths,
		remixedBand,
		remixes: await remixesOnShelf(ctx, kit, makerId),
	};
}

/**
 * Which of the kits made from theirs a maker is told of once on the shelf: others',
 * while those credit it by name (`mayBeNamed`), since from a kit shared by link one
 * would say who had the link. None that a block of the maker's or "Hide it from me"
 * keeps off the shelf for them. Null when none may be.
 */
export async function remixesTold(
	ctx: QueryCtx,
	original: Doc<"kits">,
	makerId: Id<"emotional_profiles">
): Promise<((remix: Doc<"kits">) => Promise<boolean>) | null> {
	if (!mayBeNamed(original)) {
		return null;
	}
	const hidden = await hiddenFor(ctx, makerId);
	return async (remix) =>
		remix.makerUserId !== makerId && !(await hidden(remix));
}

async function remixesOnShelf(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	makerId: Id<"emotional_profiles">
) {
	const told = await remixesTold(ctx, kit, makerId);
	if (!told) {
		return [];
	}
	const newestFirst = ctx.db
		.query("kits")
		.withIndex("by_remixOfKitId_and_shelf", (q) =>
			q.eq("remixOfKitId", kit._id).eq("shelf", "listed")
		)
		.order("desc");
	const shown: { id: Id<"kits">; name: string }[] = [];
	for await (const remix of newestFirst) {
		const listed = await listedKit(ctx, remix);
		if (listed && (await told(remix))) {
			shown.push({ id: remix._id, name: listed.version.name });
		}
		if (shown.length === REMIXES_SHOWN) {
			break;
		}
	}
	return shown;
}
