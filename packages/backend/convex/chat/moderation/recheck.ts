import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { internalMutation, type MutationCtx } from "../../_generated/server";
import { type CheckedKey, checkedBy } from "../core/checked";
import { checkedFields } from "./validators";
import { unansweredChecks } from "./verdicts";

/**
 * A check that failed or was lost may have missed a crisis, so it is run again after the
 * message was decided on. Its answer leaves a verdict, brings help, and takes back a message that
 * should not have gone out (`late.ts`). One that was blocked stays so.
 */

const MINUTE_MS = 60_000;
/** The first is past the time any request is given; the last outlasts a short outage. */
const RECHECK_AFTER_MS = [15_000, 2 * MINUTE_MS, 15 * MINUTE_MS];

/** Has the checks of what was decided on looked at again, if any has yet to answer in full. */
export async function startRecheck(
	ctx: MutationCtx,
	key: CheckedKey
): Promise<void> {
	if ((await unansweredChecks(ctx, key)).length > 0) {
		await scheduleRecheck(ctx, key, 0);
	}
}

async function scheduleRecheck(
	ctx: MutationCtx,
	key: CheckedKey,
	tried: number
) {
	const after = RECHECK_AFTER_MS[tried];
	if (after !== undefined) {
		await ctx.scheduler.runAfter(
			after,
			internal.chat.moderation.recheck.again,
			{ ...key, tried }
		);
	}
}

/** The next one is set here, not by the checks, which could be lost again. */
export const again = internalMutation({
	args: { ...checkedFields, tried: v.number() },
	handler: async (ctx, { tried, ...key }) => {
		const checked = await checkedBy(ctx, key);
		// What its author took away isn't read again.
		if (!checked || checked.text === null) {
			return null;
		}
		const checks = await unansweredChecks(ctx, key);
		if (checks.length > 0) {
			await ctx.scheduler.runAfter(0, internal.chat.moderation.check.run, {
				...key,
				checks,
			});
			await scheduleRecheck(ctx, key, tried + 1);
		}
		return null;
	},
	returns: v.null(),
});
