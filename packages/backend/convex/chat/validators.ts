import { type Infer, v } from "convex/values";
import { resourceValidator } from "../lib/validators";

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

export const editStateValidator = v.union(
	v.literal("pending"),
	v.literal("released"),
	v.literal("blocked"),
	/** Its author wrote another in its place, gave it up, or deleted the message. */
	v.literal("dropped")
);

/** Why words were removed. `edited`: an edit took their place. `hidden`: Xolace took them down. */
export const removedReasonValidator = v.union(
	v.literal("account_deleted"),
	v.literal("deleted"),
	v.literal("edited"),
	v.literal("hidden")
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

/**
 * Why a message or an edit stayed its author's alone: a rule, a chat no longer open, or that Xolace
 * stopped the chat (`locked`) or them, while it was being checked. `contact_unchecked`: it may share
 * contact details, and the check that would know gave no answer. That is no rule broken, so it is
 * never a reason to report.
 */
export const notSentReasonValidator = v.union(
	...blockReasonValidator.members,
	v.literal("contact_unchecked"),
	v.literal("resting"),
	v.literal("ended"),
	v.literal("locked"),
	v.literal("restricted"),
	v.literal("banned")
);
export type NotSentReason = Infer<typeof notSentReasonValidator>;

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

/**
 * A card, by `kind`, with what it shows. Only widens: a build shows `fallbackText` for a
 * kind it doesn't know. The plan's other kinds arrive with the tickets that write them.
 */
export const cardValidator = v.union(
	v.object({
		kind: v.literal("crisis_resources"),
		resources: v.array(resourceValidator),
	}),
	/** What came of a report: its reporter's alone. Never what was done, or to whom. */
	v.object({
		/** They can still report it again or block the other. */
		canGoOn: v.boolean(),
		kind: v.literal("report_outcome"),
		outcome: v.union(
			v.literal("acted"),
			v.literal("reviewed"),
			/** It was a worry about someone's safety, however it closed. */
			v.literal("worry")
		),
	}),
	/** What a seeker sees first in a chat with a Xolacer: theirs alone. */
	v.object({ kind: v.literal("safety_tips") }),
	/** Something they sent broke the rules: theirs alone. */
	v.object({
		/** They could still send there as it came. */
		canGoOn: v.boolean(),
		kind: v.literal("warning"),
	}),
	/** How to respond to a seeker in crisis: its Xolacer's alone. */
	v.object({ kind: v.literal("xolacer_crisis_guide") })
);
export type Card = Infer<typeof cardValidator>;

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
