import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type MutationCtx, mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { firstQuestion, holdsBackFirst } from "./firstQuestion";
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
 * an empty list, and Reflect asks its built-in question. For a first reflection, one
 * built on what they told onboarding leads (`firstQuestion`), looking like any other.
 */
export const waiting = query({
	args: {
		/**
		 * Who it is for: their Clerk user ID. As an account changes, a phone can still hold
		 * the last answer for the same arguments, so one built on onboarding goes only to an
		 * app that says who is asking. Older apps don't, and get ordinary questions.
		 */
		clerkUserId: v.optional(v.string()),
		now: queryNowArg,
		timeOfDay: openingTimeValidator,
	},
	handler: async (
		ctx,
		{ clerkUserId, now, timeOfDay }
	): Promise<Infer<typeof pickedValidator>[]> => {
		const { identity, profile } = await requireAuth(ctx);
		if (clerkUserId && clerkUserId !== identity.subject) {
			return [];
		}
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
		const order = (a: Doc<"opening_questions">, b: Doc<"opening_questions">) =>
			placeFor(profile._id, a._id) - placeFor(profile._id, b._id);
		const first = clerkUserId
			? await firstQuestion(ctx, profile, { order, timeOfDay })
			: null;
		const ordinary = [
			...(await general(undefined)),
			...(await general(timeOfDay)),
		]
			.filter((question) => !seenIds.has(question._id))
			.sort(order);
		return [...(first ? [first] : []), ...ordinary]
			.slice(0, HANDED_OUT)
			.map(({ _id, text }) => ({ questionId: _id, text }));
	},
	returns: v.array(pickedValidator),
});

/** They saw this question. Again only moves the time. */
export const markShown = mutation({
	args: {
		/**
		 * Who saw it, when the app says: sent once they are back online, it can arrive
		 * as the next account, whose own question it would use up.
		 */
		clerkUserId: v.optional(v.string()),
		questionId: v.id("opening_questions"),
	},
	handler: async (ctx, { clerkUserId, questionId }) => {
		const { identity, profile } = await requireAuth(ctx);
		if (clerkUserId && clerkUserId !== identity.subject) {
			return null;
		}
		const question = await ctx.db.get("opening_questions", questionId);
		if (!question) {
			return null;
		}
		const shownAt = Date.now();
		const seen = {
			...(question.topic && { hadTopic: true as const }),
			shownAt,
		};
		const view = await ctx.db
			.query("opening_question_views")
			.withIndex("by_emotionalProfileId_and_questionId", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("questionId", questionId)
			)
			.unique();
		if (view) {
			await ctx.db.patch("opening_question_views", view._id, seen);
		} else {
			await ctx.db.insert("opening_question_views", {
				emotionalProfileId: profile._id,
				questionId,
				...seen,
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
			if (!(await holdsBackFirst(ctx, profile, old))) {
				await ctx.db.delete("opening_question_views", old._id);
			}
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
