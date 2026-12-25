import { type Infer, v } from "convex/values";

export const conversationKindValidator = v.union(
	v.literal("xolacer_chat"),
	v.literal("announcements"),
	v.literal("huddle")
);

export const conversationStatusValidator = v.union(
	v.literal("upcoming"),
	v.literal("open"),
	v.literal("resting"),
	v.literal("closed")
);

export const memberRoleValidator = v.union(
	v.literal("seeker"),
	v.literal("xolacer"),
	v.literal("participant")
);

export const itemTypeValidator = v.union(
	v.literal("message"),
	v.literal("card"),
	v.literal("event")
);

export const itemStateValidator = v.union(
	v.literal("pending"),
	v.literal("released"),
	v.literal("blocked")
);

export const blockReasonValidator = v.union(
	v.literal("contact_details"),
	v.literal("sexual_content"),
	v.literal("threat"),
	v.literal("violence"),
	v.literal("minors"),
	v.literal("other")
);
export type BlockReason = Infer<typeof blockReasonValidator>;

export const itemAuthorValidator = v.union(
	v.object({
		kind: v.literal("member"),
		profileId: v.id("emotional_profiles"),
	}),
	v.object({ kind: v.literal("facilitator"), persona: v.string() }),
	/** The staff member is kept for audit and never returned to a camper. */
	v.object({
		kind: v.literal("xolace"),
		staffClerkUserId: v.optional(v.string()),
	})
);

export const itemPartValidator = v.object({
	facets: v.optional(
		v.array(
			v.object({
				end: v.number(),
				start: v.number(),
				style: v.string(),
				url: v.optional(v.string()),
			})
		)
	),
	text: v.string(),
	type: v.literal("text"),
});

export const timelineEventKindValidator = v.union(
	v.literal("accepted"),
	v.literal("asked_again"),
	v.literal("rested"),
	v.literal("picked_back_up"),
	v.literal("ended")
);

export const timelineEventValidator = v.object({
	actorProfileId: v.optional(v.id("emotional_profiles")),
	kind: timelineEventKindValidator,
	reason: v.optional(v.string()),
	subjectProfileId: v.optional(v.id("emotional_profiles")),
});
