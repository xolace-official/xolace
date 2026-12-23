import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { boughtTooSoon, kindlingAllowance } from "./freeWeek";
import { kindlingSlotOpen } from "./settingUp";

/**
 * What to tell a user not on Plus about their next kindling (#1336):
 * - `open`: their next qualifying session makes one;
 * - `used`: this week's was made, and `nextFreeAt` is when the next can be;
 * - `off`: free kindlings are switched off, so only Plus makes one.
 *
 * `buyingMakesOne`: whether buying Plus now, from a session that qualifies,
 * makes one for that session. A pitch may promise it only then.
 *
 * Held to within an hour of the server's clock, since a phone days fast would
 * be promised a kindling it can't have. `now` is the time it was answered for:
 * the app counts the days to `nextFreeAt` from it, never from the phone's clock.
 *
 * Asked only by an app that shows a kindling without Plus, so it takes no
 * `withFree`. A user on Plus is always `open`: the week doesn't limit them.
 */
export const get = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const now = hourlyNow(args.now);
		const allowance = await kindlingAllowance(ctx, profile, {
			now,
			withFree: true,
		});
		if (allowance.allowed) {
			return { status: "open" as const };
		}
		// The daily slot keeps its own clock (the rate limiter's, on the server), so
		// it can reopen without this query re-running; a new `now` re-reads it.
		const buyingMakesOne =
			!(await boughtTooSoon(ctx, profile._id, now)) &&
			(await kindlingSlotOpen(ctx, profile._id));
		return allowance.reason === "free_week_used"
			? {
					buyingMakesOne,
					nextFreeAt: allowance.nextFreeAt,
					now,
					status: "used" as const,
				}
			: { buyingMakesOne, status: "off" as const };
	},
	returns: v.union(
		v.object({ status: v.literal("open") }),
		v.object({
			buyingMakesOne: v.boolean(),
			nextFreeAt: v.number(),
			now: v.number(),
			status: v.literal("used"),
		}),
		v.object({ buyingMakesOne: v.boolean(), status: v.literal("off") })
	),
});
