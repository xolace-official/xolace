import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import { weekStartUtc } from "../lib/cohortCard";
import { KIT_NUMBERS } from "../lib/shared";
import { noteFirstNumbers } from "./notices";

/**
 * What a maker sees of their kit's numbers (#1254, #1196): rounded, and as they
 * were on Monday, so neither a number nor when it moved says who did what. Each
 * week's overwrites the last. Nothing below its threshold is in it, and nothing
 * else about the counts ever reaches a maker (`./howItsGoing.ts`).
 */

const BATCH = 100;
const BANDS = [KIT_NUMBERS.bandsTo, 20, 10, KIT_NUMBERS.from] as const;
const ANSWERED_MIN = 10;

const peopleBand = (people: number): number | undefined =>
	people > KIT_NUMBERS.bandsTo
		? Math.round(people / 10) * 10
		: BANDS.find((band) => people >= band);

/** None helped reads as "didn't help", which a maker is never told. */
function helpedTenths({
	answered,
	helped,
}: Doc<"kit_stats">): number | undefined {
	if (answered < ANSWERED_MIN) {
		return;
	}
	const tenths = Math.round((helped / answered) * 10);
	return tenths > 0 ? tenths : undefined;
}

/**
 * Takes this week's snapshot of every kit, a batch at a time. One that has this
 * week's is left alone, so a second run in the week changes nothing.
 */
export const take = internalMutation({
	args: { cursor: v.optional(v.string()) },
	handler: async (ctx, { cursor }) => {
		const asOf = weekStartUtc(Date.now());
		const batch = await ctx.db
			.query("kit_stats")
			.paginate({ cursor: cursor ?? null, numItems: BATCH });
		for (const stats of batch.page) {
			if (stats.snapshot?.asOf === asOf) {
				continue;
			}
			const addedBand = peopleBand(stats.added);
			await ctx.db.patch("kit_stats", stats._id, {
				snapshot: {
					addedBand,
					asOf,
					helpedTenths: helpedTenths(stats),
					remixedBand: peopleBand(stats.remixed),
				},
			});
			// They only go up, so this is once per kit.
			if (addedBand && !stats.snapshot?.addedBand) {
				await noteFirstNumbers(ctx, stats.kitId);
			}
		}
		if (!batch.isDone) {
			await ctx.scheduler.runAfter(0, internal.kits.statsSnapshot.take, {
				cursor: batch.continueCursor,
			});
		}
		return null;
	},
	returns: v.null(),
});
