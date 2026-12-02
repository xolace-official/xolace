/**
 * The signed-in user's credits (#966), for every client that shows a
 * balance: the Settings card today, "Plus & credits" (#970) and talk (#967)
 * next. `allotted` refills monthly; `purchased` (#968) came from credit
 * packs and never expires; `total` is their sum, what to show as the balance.
 */
import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { TALK_CREDITS_PER_MINUTE } from "./config";
import { readCredits } from "./credits";

/**
 * `now` comes from the client (a query must not read the clock) and is
 * re-sent once `refillsAt` has passed. Display only: every write refills on
 * the server's clock. `refillsOn` is that refill's local date
 * ("YYYY-MM-DD"), so a client can name it without knowing the timezone.
 * `talkMinutes` is whole talk minutes the total buys, rounded down.
 * `settling` (#967): a talk has ended but its charge hasn't landed, so the
 * total is low for now and should not read as "out of talk time".
 */
export const mine = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const { profile } = await requireAuth(ctx);
		const { allotted, purchased, refillsAt, refillsOn, settling, total } =
			await readCredits(ctx, profile, now);
		return {
			allotted,
			purchased,
			refillsAt,
			refillsOn,
			settling,
			talkMinutes: Math.floor(total / TALK_CREDITS_PER_MINUTE),
			total,
		};
	},
	returns: v.object({
		allotted: v.number(),
		purchased: v.number(),
		refillsAt: v.number(),
		refillsOn: v.string(),
		settling: v.boolean(),
		talkMinutes: v.number(),
		total: v.number(),
	}),
});
