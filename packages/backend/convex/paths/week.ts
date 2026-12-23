import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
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
 * Asked only by an app that shows a kindling without Plus, so it takes no
 * `withFree`. A user on Plus is always `open`: the week doesn't limit them.
 */
export const get = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const now = clientNow(args.now);
		const allowance = await kindlingAllowance(ctx, profile, {
			now,
			withFree: true,
		});
		if (allowance.allowed) {
			return { week: "open" as const };
		}
		const buyingMakesOne =
			!(await boughtTooSoon(ctx, profile._id, now)) &&
			(await kindlingSlotOpen(ctx, profile._id));
		return allowance.reason === "free_week_used"
			? {
					buyingMakesOne,
					nextFreeAt: allowance.nextFreeAt,
					week: "used" as const,
				}
			: { buyingMakesOne, week: "off" as const };
	},
	returns: v.union(
		v.object({ week: v.literal("open") }),
		v.object({
			buyingMakesOne: v.boolean(),
			nextFreeAt: v.number(),
			week: v.literal("used"),
		}),
		v.object({ buyingMakesOne: v.boolean(), week: v.literal("off") })
	),
});
