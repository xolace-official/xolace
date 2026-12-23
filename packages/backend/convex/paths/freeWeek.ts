import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hasPremium } from "../lib/premium";

/**
 * Who may get a kindling now (#1335). On Plus, always; without it, one a week
 * while `KINDLING_FREE_WEEKLY` is on. The one-a-day limit is separate and holds
 * for everyone (`kindlingSlotOpen`, `settingUp.ts`).
 */

const ON = new Set(["true", "1", "on", "yes"]);

/**
 * The switch for free kindlings: the Convex env var `KINDLING_FREE_WEEKLY`,
 * where missing means off. Off, no new one is made; one a user already has
 * stays, tracks included, until it ends (ADR 0021).
 */
const freeWeeklyOn = () =>
	ON.has(process.env.KINDLING_FREE_WEEKLY?.trim().toLowerCase() ?? "");

const FREE_WEEK_MS = 7 * 86_400_000;

/**
 * Sent by a client that shows a kindling, and plays its tracks, without Plus
 * (ADR 0021).
 * @deprecated Older clients omit it and a user not on Plus gets no kindling:
 * the app would open the paywall on its tracks.
 */
// DEPRECATED(remove-after: app >= first version that sends it): answer whatever the plan once no client omits this.
export const withFreeArg = v.optional(v.boolean());

/** Whether to show a kindling to this caller: on Plus, or in an app that can. */
export const showsKindling = async (
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	withFree: boolean | undefined
) => withFree === true || (await hasPremium(ctx, profile));

export type KindlingAllowance =
	| { allowed: true }
	/** Not on Plus, and the switch is off or the app is too old to show one. */
	| { allowed: false; reason: "plus_required" }
	/** `nextFreeAt`: when the next free one can be made. */
	| { allowed: false; nextFreeAt: number; reason: "free_week_used" };

/**
 * The one rule for "may this user get a kindling now?". The week is a rolling 7
 * days from their newest kindling, whatever plan they were on when it was made.
 */
export async function kindlingAllowance(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	{ now, withFree }: { now: number; withFree: boolean | undefined }
): Promise<KindlingAllowance> {
	if (await hasPremium(ctx, profile)) {
		return { allowed: true };
	}
	if (!(withFree && freeWeeklyOn())) {
		return { allowed: false, reason: "plus_required" };
	}
	const newest = await ctx.db
		.query("paths")
		.withIndex("by_emotionalProfileId_and_generatedAt", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.order("desc")
		.first();
	const nextFreeAt = newest ? newest.generatedAt + FREE_WEEK_MS : now;
	return nextFreeAt <= now
		? { allowed: true }
		: { allowed: false, nextFreeAt, reason: "free_week_used" };
}
