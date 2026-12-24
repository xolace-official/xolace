import type { api } from "@xolace/backend/api";
import { KIT_NUMBERS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import { HOW_ITS_GOING } from "./copy";

/** How a kit of theirs is going, as `kits.page.get` sends it to its maker (#1254). */
export type HowItsGoing = NonNullable<
	Exclude<
		FunctionReturnType<typeof api.kits.page.get>,
		{ kind: "closed" }
	>["howItsGoing"]
>;

/** "5+", then "About 60". */
export const peopleIn = (band: number): string =>
	band > KIT_NUMBERS.bandsTo
		? HOW_ITS_GOING.about(band)
		: HOW_ITS_GOING.atLeast(band);

/** The block's lines, in order: people, whether it helped, then remixes. */
export function goingLines({
	addedBand,
	helpedTenths,
	remixedBand,
}: Pick<HowItsGoing, "addedBand" | "helpedTenths" | "remixedBand">): string[] {
	return [
		addedBand
			? HOW_ITS_GOING.added(peopleIn(addedBand))
			: HOW_ITS_GOING.few(KIT_NUMBERS.from),
		...(helpedTenths ? [HOW_ITS_GOING.helped(helpedTenths)] : []),
		...(remixedBand ? [HOW_ITS_GOING.remixed(peopleIn(remixedBand))] : []),
	];
}
