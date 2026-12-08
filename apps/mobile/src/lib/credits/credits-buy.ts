import {
	PIECE_CREDITS_PER_MINUTE,
	TALK_CREDITS_PER_MINUTE,
} from "@xolace/backend/shared";

/**
 * Plus's monthly allotment: the server's `PLUS_ALLOTMENT`
 * (credits/config.ts). Display only; change both together.
 */
export const PLUS_MONTHLY_CREDITS = 1800;

/** "1,800": a credit count as every screen writes it. */
export const creditCount = (n: number) => n.toLocaleString("en-US");

/**
 * What `credits` buy today, in both things they pay for: "≈ 20 min of talk
 * or 12 of music". Rounded down, so never more than they buy, and never
 * "≈ 0". Talk screens keep their own minutes; this is for everywhere
 * credits are shown as credits.
 */
export function creditsBuy(credits: number): string {
	const talk = Math.floor(credits / TALK_CREDITS_PER_MINUTE);
	const music = Math.floor(credits / PIECE_CREDITS_PER_MINUTE);
	if (talk === 0) {
		return credits > 0 ? "Under a minute of talk or music" : "None left";
	}
	if (music === 0) {
		return `≈ ${talk} min of talk, under a minute of music`;
	}
	return `≈ ${talk} min of talk or ${music} of music`;
}

/** What credits pay for, and what each costs: the footnote wherever they're explained. */
export const CREDITS_PAY_FOR = `Talks use ${TALK_CREDITS_PER_MINUTE} credits a minute and pieces ${PIECE_CREDITS_PER_MINUTE} a minute.`;
