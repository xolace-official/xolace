import { TALK_MIN_TO_START } from "@xolace/backend/shared";

/** One talk's longest (15 min): with this many credits (1 credit = 1 s), a talk isn't limited by them. */
export const TALK_CEILING_S = 15 * 60;
/**
 * Plus's monthly allotment in talk minutes: the server's `PLUS_ALLOTMENT`
 * (credits/config.ts) over 60. Display only; change both together.
 */
export const PLUS_TALK_MINUTES = 30;
/** Allotted credits refill on the local 1st (#966); bought ones never expire (#968). */
const TALK_TIME_RESETS = "Monthly talk time refills on the 1st";
/** Fewer credits than a talk needs to start (#967). */
export const OUT_OF_TALK_TIME =
	"You're out of talk time for now. It refills on the 1st.";

/**
 * The credits talk shows: undefined while they load or while a talk's charge
 * is still settling (the total is low only until it lands, #967).
 */
export const talkCredits = (
	credits: { total: number; settling: boolean } | undefined
): number | undefined => (credits?.settling ? undefined : credits?.total);

/** True when `credits` can't start a talk; never while they're unknown. */
export const tooFewToTalk = (credits: number | undefined): boolean =>
	credits !== undefined && credits < TALK_MIN_TO_START;

export function talkTimeLine(credits: number): string | null {
	if (credits >= TALK_CEILING_S) {
		return null;
	}
	if (tooFewToTalk(credits)) {
		return OUT_OF_TALK_TIME;
	}
	return `About ${Math.floor(credits / 60)} talk minutes left. ${TALK_TIME_RESETS}.`;
}
