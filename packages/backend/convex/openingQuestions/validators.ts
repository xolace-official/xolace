import { v } from "convex/values";

/** What someone can say in onboarding is weighing on them, less the two that name nothing. */
export const openingTopicValidator = v.union(
	v.literal("work"),
	v.literal("relationships"),
	v.literal("family"),
	v.literal("identity"),
	v.literal("health"),
	v.literal("money"),
	v.literal("purpose"),
	v.literal("a_loss"),
	v.literal("big_change")
);

/** The part of the day a question suits, on the person's own clock (`openingTimeAt`). */
export const openingTimeValidator = v.union(
	v.literal("morning"),
	v.literal("afternoon"),
	v.literal("evening")
);
