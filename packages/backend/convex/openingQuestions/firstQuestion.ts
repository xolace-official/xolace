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
 * no question: asking about work would step around it. "Can't name it" or "prefer not
 * to say", even beside a topic, is no topic.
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
	for (const said of intake.weighingOn ?? []) {
		if (said === "cant_name_yet" || said === "prefer_not_to_say") {
			return [];
		}
		topics.push(said);
	}
	const gentle = topics.filter((topic) => GENTLE.has(topic));
	return gentle.length > 0 ? gentle : topics;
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
 * The question for a first reflection, picked by what they told onboarding. None when
 * they have reflected, have no topic to use, or saw one of these in the last 14 days
 * (`seen`): one at a time, so a swap never leads to a second. None, too, with no
 * question switched on for their topics.
 */
export async function firstQuestion(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	{
		order,
		seen,
		timeOfDay,
	}: {
		order: (a: Question, b: Question) => number;
		seen: readonly Question["_id"][];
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
	const shown = await Promise.all(
		seen.map((id) => ctx.db.get("opening_questions", id))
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
