import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import {
	action,
	internalMutation,
	internalQuery,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { purgeProfilePastCutoff } from "../jobs/dataRetention";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { retentionShortens } from "../lib/shared";
import { dataRetentionPreferenceValidator } from "../lib/validators";
import { updatePreferences } from "../preferences";
import { nextRunCutoff, sessionsBefore } from "./retentionCutoff";

/**
 * The most sessions the count reads; past it the answer is "more than
 * `MAX_COUNTED`". A session row tops out near 70 KB: a talk's `rawInput` is up
 * to 20,000 characters, which in CJK is about 60 KB of UTF-8, plus its mirror
 * and memory text. 101 rows stay near 7 MB, under half a query's 16 MiB read
 * limit; text sessions are a few KB each. A daily user crosses 100 only after
 * more than three months past the cutoff, and by then the exact number no
 * longer changes what the warning says.
 */
export const MAX_COUNTED = 100;

const retentionCount = v.object({ capped: v.boolean(), count: v.number() });

async function countPastRetention(
	ctx: QueryCtx,
	retention: Infer<typeof dataRetentionPreferenceValidator>,
	now: number
) {
	const { profile } = await requireAuth(ctx);
	if (retention === "indefinite") {
		return { capped: false, count: 0 };
	}
	const cutoff = nextRunCutoff(retention, now);
	const rows = await sessionsBefore(ctx.db, profile._id, cutoff).take(
		MAX_COUNTED + 1
	);
	return {
		capped: rows.length > MAX_COUNTED,
		count: Math.min(rows.length, MAX_COUNTED),
	};
}

export const countAt = internalQuery({
	args: { now: v.number(), retention: dataRetentionPreferenceValidator },
	handler: (ctx, args) => countPastRetention(ctx, args.retention, args.now),
	returns: retentionCount,
});

/** The count the alert shows, on the server's clock. */
export const previewRetention = action({
	args: { retention: dataRetentionPreferenceValidator },
	handler: (ctx, args): Promise<Infer<typeof retentionCount>> =>
		ctx.runQuery(internal.privacy.retention.countAt, {
			now: Date.now(),
			retention: args.retention,
		}),
	returns: retentionCount,
});

/**
 * The count on the clock: shipped builds call it with no `now` (`clientNow`
 * reads the server's). It takes `now` only so it never reads the clock itself.
 *
 * @deprecated Builds that send `now` call `previewRetention`: a phone's clock
 * can run slow, and the count must not miss what the server deletes.
 */
// DEPRECATED(remove-after: app >= first version that calls previewRetention): the count on the client's clock; replaced by previewRetention.
export const countSessionsPastRetention = query({
	args: {
		now: queryNowArg,
		retention: dataRetentionPreferenceValidator,
	},
	handler: (ctx, args) =>
		countPastRetention(ctx, args.retention, clientNow(args.now)),
	returns: retentionCount,
});

/**
 * Save a retention preference and, when it shortens retention, delete what
 * it lets go right away: the alert's "Delete them". Only the redesigned
 * Settings calls this; `preferences.update` keeps saving without deleting.
 *
 * - Lengthening, keeping the same value, and `indefinite` delete nothing.
 *
 * Returns `{ scheduled }`: true when a continuation will delete more.
 */
export const applyRetentionNow = mutation({
	args: { preference: dataRetentionPreferenceValidator },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const before = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		await updatePreferences(ctx, {
			dataRetentionPreference: args.preference,
		});
		if (
			args.preference === "indefinite" ||
			!before ||
			!retentionShortens(before.dataRetentionPreference, args.preference)
		) {
			return { scheduled: false };
		}
		const cutoff = nextRunCutoff(args.preference, Date.now());
		const { more } = await purgeProfilePastCutoff(ctx, profile._id, cutoff);
		if (more) {
			await ctx.scheduler.runAfter(
				0,
				internal.privacy.retention.continueRetentionPurge,
				{
					cutoff,
					emotionalProfileId: profile._id,
					preference: args.preference,
				}
			);
		}
		return { scheduled: more };
	},
	returns: v.object({ scheduled: v.boolean() }),
});

export const continueRetentionPurge = internalMutation({
	args: {
		cutoff: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		preference: v.union(v.literal("6_months"), v.literal("1_year")),
	},
	handler: async (ctx, args) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.unique();
		if (prefs?.dataRetentionPreference !== args.preference) {
			return null;
		}
		const { more } = await purgeProfilePastCutoff(
			ctx,
			args.emotionalProfileId,
			args.cutoff
		);
		if (more) {
			await ctx.scheduler.runAfter(
				0,
				internal.privacy.retention.continueRetentionPurge,
				args
			);
		}
		return null;
	},
	returns: v.null(),
});
