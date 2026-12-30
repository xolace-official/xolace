import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { findIntake } from "../intake/save";
import { memorySetting } from "../memory/gate";

type Question = Doc<"opening_questions">;
type Topic = NonNullable<Question["topic"]>;

/** Never named: their questions are open ones that don't say what they are about (`firstSet.ts`). */
const GENTLE: ReadonlySet<Topic> = new Set(["a_loss", "health", "identity"]);

/**
 * What they told onboarding is weighing on them, in the order to try: as saved, what
 * they said first leads. Beside a gentle one the others are left out, even when it has
 * no question: asking about work would step around it. "Can't name it" is no topic, even
 * beside another, unless that one is gentle. "Prefer not to say" always is no topic.
 */
async function topicsOf(
	ctx: QueryCtx,
	{ _id: profileId }: Doc<"emotional_profiles">
): Promise<Topic[]> {
	const { personalMemory, since } = await memorySetting(ctx, profileId);
	if (!personalMemory) {
		return [];
	}
	const intake = await findIntake(ctx, profileId);
	// Turning personal memory back on starts fresh: what they said before stays unused.
	if (!intake || intake.completedAt < since) {
		return [];
	}
	const topics: Topic[] = [];
	let cantNameIt = false;
	for (const said of intake.weighingOn ?? []) {
		if (said === "prefer_not_to_say") {
			return [];
		}
		if (said === "cant_name_yet") {
			cantNameIt = true;
		} else {
			topics.push(said);
		}
	}
	const gentle = topics.filter((topic) => GENTLE.has(topic));
	if (gentle.length > 0) {
		return gentle;
	}
	return cantNameIt ? [] : topics;
}

/**
 * Whether they have ever told Xolace something in a session. Crisis, an error and one
 * they left all count once words were sent; opening Reflect and leaving doesn't. The
 * count outlives sessions that are deleted, and starts over with a data wipe.
 */
async function hasReflected(
	ctx: QueryCtx,
	{ _id: profileId, sessionCount }: Doc<"emotional_profiles">
): Promise<boolean> {
	if (sessionCount > 0) {
		return true;
	}
	// Stops at the first with words. One without is a send that failed, so there are few.
	for await (const { rawInputLength } of ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) =>
			q.eq("emotionalProfileId", profileId)
		)) {
		if (rawInputLength !== undefined) {
			return true;
		}
	}
	return false;
}

/**
 * Whether an old view still holds back a question for a first reflection: one with a
 * topic, for someone still to reflect. Kept, so one they swapped away never comes back.
 */
export async function holdsBackFirst(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	{ questionId }: Doc<"opening_question_views">
): Promise<boolean> {
	const question = await ctx.db.get("opening_questions", questionId);
	return question?.topic !== undefined && !(await hasReflected(ctx, profile));
}

/**
 * The question for a first reflection, picked by what they told onboarding. None when
 * they have reflected, have no topic to use, or ever saw one of these: a person gets
 * one, so a swap never leads to a second. None, too, with no question switched on for
 * their topics.
 */
export async function firstQuestion(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	{
		order,
		timeOfDay,
	}: {
		order: (a: Question, b: Question) => number;
		timeOfDay: NonNullable<Question["timeOfDay"]>;
	}
): Promise<Question | null> {
	if (await hasReflected(ctx, profile)) {
		return null;
	}
	const topics = await topicsOf(ctx, profile);
	if (topics.length === 0) {
		return null;
	}
	// Few: a view goes once it no longer holds a question back (`markShown`).
	const views = await ctx.db
		.query("opening_question_views")
		.withIndex("by_emotionalProfileId_and_shownAt", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.collect();
	const shown = await Promise.all(
		views.map((view) => ctx.db.get("opening_questions", view.questionId))
	);
	if (shown.some((question) => question?.topic)) {
		return null;
	}
	for (const topic of topics) {
		// Bounded by how many questions staff wrote.
		const about = await ctx.db
			.query("opening_questions")
			.withIndex("by_active_and_topic_and_timeOfDay", (q) =>
				q.eq("active", true).eq("topic", topic)
			)
			.collect();
		const [first] = about
			.filter((q) => !q.timeOfDay || q.timeOfDay === timeOfDay)
			.sort(order);
		if (first) {
			return first;
		}
	}
	return null;
}
