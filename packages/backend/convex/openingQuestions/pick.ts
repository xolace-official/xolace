import { type Infer, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { type MutationCtx, mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { openingTimeValidator } from "./validators";

const DAY_MS = 86_400_000;
export const REPEAT_AFTER_MS = 14 * DAY_MS;
/** A few at once, so the next one is on the phone before it is needed. */
const HANDED_OUT = 5;
const BATCH_SIZE = 100;

/** An order that is each person's own and holds still, since a query must answer the same twice. */
function placeFor(profileId: string, questionId: string): number {
	let hash = 2_166_136_261;
	for (const char of `${profileId}:${questionId}`) {
		hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16_777_619);
	}
	return hash >>> 0;
}

const pickedValidator = v.object({
	questionId: v.id("opening_questions"),
	text: v.string(),
});

/**
 * The questions Reflect may open with now, the next one first: switched on, for
 * any time or this one, and not shown to them in the last 14 days. None left is
 * an empty list, and Reflect asks its built-in question.
 */
export const waiting = query({
	args: { now: queryNowArg, timeOfDay: openingTimeValidator },
	handler: async (
		ctx,
		{ now, timeOfDay }
	): Promise<Infer<typeof pickedValidator>[]> => {
		const { profile } = await requireAuth(ctx);
		// Both reads are bounded by how many questions staff wrote.
		const general = (time: typeof timeOfDay | undefined) =>
			ctx.db
				.query("opening_questions")
				.withIndex("by_active_and_topic_and_timeOfDay", (q) =>
					q.eq("active", true).eq("topic", undefined).eq("timeOfDay", time)
				)
				.collect();
		const seen = await ctx.db
			.query("opening_question_views")
			.withIndex("by_emotionalProfileId_and_shownAt", (q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.gt("shownAt", hourlyNow(now) - REPEAT_AFTER_MS)
			)
			.collect();
		const seenIds = new Set(seen.map((view) => view.questionId));
		return [...(await general(undefined)), ...(await general(timeOfDay))]
			.filter((question) => !seenIds.has(question._id))
			.sort(
				(a, b) => placeFor(profile._id, a._id) - placeFor(profile._id, b._id)
			)
			.slice(0, HANDED_OUT)
			.map(({ _id, text }) => ({ questionId: _id, text }));
	},
	returns: v.array(pickedValidator),
});

/** They saw this question. Again only moves the time. */
export const markShown = mutation({
	args: { questionId: v.id("opening_questions") },
	handler: async (ctx, { questionId }) => {
		const { profile } = await requireAuth(ctx);
		if (!(await ctx.db.get("opening_questions", questionId))) {
			return null;
		}
		const shownAt = Date.now();
		const view = await ctx.db
			.query("opening_question_views")
			.withIndex("by_emotionalProfileId_and_questionId", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("questionId", questionId)
			)
			.unique();
		if (view) {
			await ctx.db.patch("opening_question_views", view._id, { shownAt });
		} else {
			await ctx.db.insert("opening_question_views", {
				emotionalProfileId: profile._id,
				questionId,
				shownAt,
			});
		}
		const spent = await ctx.db
			.query("opening_question_views")
			.withIndex("by_emotionalProfileId_and_shownAt", (q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.lte("shownAt", shownAt - REPEAT_AFTER_MS)
			)
			.take(BATCH_SIZE);
		for (const old of spent) {
			await ctx.db.delete("opening_question_views", old._id);
		}
		return null;
	},
	returns: v.null(),
});

export async function drainQuestionViews(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	const views = await ctx.db
		.query("opening_question_views")
		.withIndex("by_emotionalProfileId_and_questionId", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.take(BATCH_SIZE);
	for (const view of views) {
		await ctx.db.delete("opening_question_views", view._id);
	}
	return views.length === BATCH_SIZE;
}
