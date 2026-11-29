import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { ACTION_WEIGHTS, localDayKey } from "../streaks/activityLog";
import { streakState } from "../streaks/state";

/**
 * The widget snapshot (#950): everything a home-screen widget may show for the
 * signed-in user. Widgets are a public surface, so this returns only what
 * ADR 0005 lets one show, already filtered here; the app turns it into the
 * widget's headline and quick action (`features/widgets/` in mobile).
 *
 * Each headline kind is one optional top-level key. Later kinds (a waiting
 * follow-up, a letter, an achievement, sparks, today's quote, the week) are
 * appended the same way: adding a key to `returns` is additive for every
 * shipped client. Never rename or remove one.
 *
 * Index-only and cheap: the app subscribes to it while open. It deliberately
 * doesn't reuse `profile.getSummary`, which also returns the user's words.
 */
export const get = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		return { streak: await streakSnapshot(ctx, profile) };
	},
	returns: v.object({
		streak: v.object({
			/** Freeze-aware live streak, the same number every surface shows. */
			current: v.number(),
			/** Lifetime local days showed up, gaps allowed; what shows at streak 0. */
			daysShowedUp: v.number(),
			/** The user's local today already counts toward the streak. */
			showedUpToday: v.boolean(),
			/** IANA timezone the local day is judged in. */
			timezone: v.string(),
		}),
	}),
});

/** Most activity_log rows one local day can hold: one per action type. */
const ROWS_PER_DAY = Object.keys(ACTION_WEIGHTS).length;

async function streakSnapshot(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
) {
	const now = Date.now();
	const state = await streakState(ctx, profile, now);
	const today = localDayKey(now, state.timezone);
	// A frozen or revived day never has a row, so it can't count as showed up.
	const todaysRows = await ctx.db
		.query("activity_log")
		.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
			q.eq("emotionalProfileId", profile._id).eq("dayKey", today)
		)
		.take(ROWS_PER_DAY);
	return {
		current: state.streak,
		daysShowedUp: profile.daysShowedUp ?? 0,
		showedUpToday: todaysRows.some((row) => ACTION_WEIGHTS[row.actionType] > 0),
		timezone: state.timezone,
	};
}
