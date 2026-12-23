import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hasPremium } from "../lib/premium";

/**
 * Who may get a kindling now (#1335). On Plus, always, except just after buying
 * it; without it, one a week while `KINDLING_FREE_WEEKLY` is on. The one-a-day
 * limit is separate and holds for everyone (`kindlingSlotOpen`, `settingUp.ts`).
 */

const ON = new Set(["true", "1", "on", "yes"]);

/**
 * The switch for free kindlings: the Convex env var `KINDLING_FREE_WEEKLY`,
 * where missing means off. Off, no new one is made; one a user already has
 * stays, tracks included, until it ends (ADR 0021).
 */
const freeWeeklyOn = () =>
	ON.has(process.env.KINDLING_FREE_WEEKLY?.trim().toLowerCase() ?? "");

const DAY_MS = 86_400_000;
const FREE_WEEK_MS = 7 * DAY_MS;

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

const newestAt = async (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<number | undefined> =>
	(
		await ctx.db
			.query("paths")
			.withIndex("by_emotionalProfileId_and_generatedAt", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.order("desc")
			.first()
	)?.generatedAt;

export type KindlingAllowance =
	| { allowed: true }
	/** Not on Plus, and the switch is off or the app is too old to show one. */
	| { allowed: false; reason: "plus_required" }
	/** `nextFreeAt`: when the next free one can be made. */
	| { allowed: false; nextFreeAt: number; reason: "free_week_used" }
	/** Just bought Plus, within a day of their last one. */
	| { allowed: false; reason: "rate_limited" };

/** What the caller knows about the kindling being asked for. */
export interface KindlingAsk {
	/** Buying Plus asked for it, not the end of a session. */
	bought?: boolean;
	/** The app that asked sent it (`withFreeArg`). */
	withFree?: boolean;
}

/**
 * Whether buying Plus now makes no kindling, for want of a day since the newest
 * one. The one-a-day limit doesn't cover that: its day starts at a random time
 * for each user, so it can end an hour after a free kindling. Only while the
 * switch is on: off, a purchase works as it did before free kindlings.
 */
export async function boughtTooSoon(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	const newest = freeWeeklyOn() ? await newestAt(ctx, profileId) : undefined;
	return newest !== undefined && now < newest + DAY_MS;
}

/**
 * The one rule for "may this user get a kindling now?". The week is a rolling 7
 * days from their newest kindling, whatever plan they were on when it was made.
 * Buying Plus makes none within a day of the newest one (`boughtTooSoon`).
 */
export async function kindlingAllowance(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	{ bought, now, withFree }: KindlingAsk & { now: number }
): Promise<KindlingAllowance> {
	if (await hasPremium(ctx, profile)) {
		return bought && (await boughtTooSoon(ctx, profile._id, now))
			? { allowed: false, reason: "rate_limited" }
			: { allowed: true };
	}
	if (!(withFree && freeWeeklyOn())) {
		return { allowed: false, reason: "plus_required" };
	}
	const newest = await newestAt(ctx, profile._id);
	const nextFreeAt = newest === undefined ? now : newest + FREE_WEEK_MS;
	return nextFreeAt <= now
		? { allowed: true }
		: { allowed: false, nextFreeAt, reason: "free_week_used" };
}
