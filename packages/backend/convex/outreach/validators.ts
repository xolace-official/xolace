import { type Infer, v } from "convex/values";
import { checkInKindValidator } from "../followUps/anchors";

/** Why Xolace is reaching out. `affirmation` is provenance, not an intent. */
export const outreachIntentValidator = v.union(
	v.literal("nudge"), // was `follow_up`
	v.literal("gentle_return"),
	v.literal("pattern_nudge"),
	v.literal("milestone"),
	v.literal("kindling_ready"),
	v.literal("domain_unlock"),
	v.literal("achievement"),
	/** Today's quote at the person's chosen time, or the backoff's last line. */
	v.literal("daily_quote"),
	/** The one email every new user gets after signing up. Email only. */
	v.literal("welcome"),
	/**
	 * Around an upcoming event in the user's memory. Made from a memory item's
	 * check-in candidate.
	 */
	v.literal("event_check_in"),
	/** The one reminder someone asked for about the question they kept. */
	v.literal("kept_question")
);
export type OutreachIntent = Infer<typeof outreachIntentValidator>;

export const outreachChannelValidator = v.union(
	v.literal("push"),
	v.literal("telegram"),
	/** Linked at sign-up; the address stays in Clerk (ADR 0004). */
	v.literal("email")
);
export type OutreachChannel = Infer<typeof outreachChannelValidator>;

/**
 * Whether email can reach a person. No row means `linked`. `unreachable`
 * after a hard bounce, `complained` after a spam complaint; routing treats
 * both as closed.
 */
export const closedEmailStatusValidator = v.union(
	v.literal("unreachable"),
	v.literal("complained")
);
export type ClosedEmailStatus = Infer<typeof closedEmailStatusValidator>;

export const emailChannelStatusValidator = v.union(
	v.literal("linked"),
	...closedEmailStatusValidator.members
);
export type EmailChannelStatus = Infer<typeof emailChannelStatusValidator>;

/** How many people email can't reach, per closed status. */
export const notReachableCountsValidator = v.object({
	complained: v.number(),
	unreachable: v.number(),
});
export type NotReachableCounts = Infer<typeof notReachableCountsValidator>;

export const emailTemplateValidator = v.union(v.literal("welcome"));
export type EmailTemplate = Infer<typeof emailTemplateValidator>;

export const followUpTierValidator = v.union(
	v.literal("acute"),
	v.literal("elevated"),
	v.literal("standard")
);
export type FollowUpTier = Infer<typeof followUpTierValidator>;

export const outreachOutcomeValidator = v.union(
	v.literal("queued"),
	v.literal("suppressed")
);

export const suppressedReasonValidator = v.union(
	v.literal("rate_limit"),
	v.literal("escalation_active"),
	v.literal("user_inactive"),
	v.literal("toggle_off"),
	v.literal("no_channel"),
	v.literal("account_deleted"),
	v.literal("card_closed"),
	v.literal("moment_seen"),
	v.literal("memory_gone"),
	v.literal("moment_passed"),
	v.literal("came_back"),
	// A kit offer's check-in, behind a session's own follow-up (#1251).
	v.literal("waits_its_turn")
);
export type SuppressedReason = Infer<typeof suppressedReasonValidator>;

/** Why a channel can't take an outreach right now. Computed, never stored. */
export const ineligibilityReasonValidator = v.union(
	v.literal("disabled"),
	v.literal("requires_plus"),
	v.literal("not_configured"),
	v.literal("paused"),
	v.literal("revoked"),
	v.literal("no_device"),
	v.literal("push_off"),
	v.literal("intent_not_allowed"),
	v.literal("bucket_full"),
	/** Email: the address hard-bounced. */
	v.literal("unreachable"),
	/** Email: the person marked one as spam. */
	v.literal("complained")
);
export type IneligibilityReason = Infer<typeof ineligibilityReasonValidator>;

export const channelPlanValidator = v.union(
	v.literal("free"),
	v.literal("plus")
);
export type ChannelPlan = Infer<typeof channelPlanValidator>;

/**
 * Push-mode: `queued → sending → sent`, ending `failed` or `unreachable`.
 * `canceled` when the work is dropped before it ran. Pull-mode
 * (`available → acknowledged`) is reserved; no pull adapter is built.
 */
export const deliveryStatusValidator = v.union(
	v.literal("queued"),
	v.literal("sending"),
	v.literal("sent"),
	v.literal("failed"),
	v.literal("unreachable"),
	v.literal("canceled"),
	v.literal("available"),
	v.literal("acknowledged")
);
export type DeliveryStatus = Infer<typeof deliveryStatusValidator>;

export const channelErrorKindValidator = v.union(
	v.literal("retry"),
	v.literal("permanent"),
	v.literal("unreachable")
);
export type ChannelErrorKind = Infer<typeof channelErrorKindValidator>;

export const identityStatusValidator = v.union(
	v.literal("active"),
	v.literal("paused"),
	v.literal("revoked")
);

export const revokedReasonValidator = v.union(
	v.literal("user_app"),
	v.literal("user_telegram"),
	v.literal("relinked"),
	v.literal("blocked"),
	v.literal("unreachable"),
	v.literal("account_deleted")
);

/** Where in the app a channel link was started. */
export const linkSourceValidator = v.union(
	v.literal("settings"),
	v.literal("offer_card")
);

export const inboundKindValidator = v.union(
	v.literal("tap"),
	v.literal("text")
);

export const inboundStatusValidator = v.union(
	v.literal("received"),
	v.literal("processed"),
	v.literal("failed"),
	v.literal("ignored")
);

export const outreachMomentValidator = v.union(
	v.object({
		achievementIds: v.array(v.id("user_achievements")),
		kind: v.literal("badges"),
	}),
	v.object({ kind: v.literal("domain_unlock"), sessionId: v.id("sessions") }),
	v.object({ kind: v.literal("daily_quote"), quoteId: v.id("daily_quotes") }),
	v.object({
		keptId: v.id("kept_questions"),
		kind: v.literal("kept_question"),
	}),
	v.object({
		cameBackFrom: v.optional(v.number()),
		// An event check-in's (#1249): delivering it opens a card for this day.
		checkIn: v.optional(
			v.object({ date: v.string(), kind: checkInKindValidator })
		),
		itemId: v.id("memory_items"),
		kind: v.literal("memory_item"),
		until: v.optional(v.number()),
	})
);
export type OutreachMoment = Infer<typeof outreachMomentValidator>;

export const outreachContentValidator = v.object({
	body: v.string(),
	title: v.optional(v.string()),
});

export const outreachVariantsValidator = v.object({
	telegram: v.optional(
		v.object({
			body: v.string(),
			quote: v.optional(v.string()),
		})
	),
});

export const reachValidator = v.union(
	v.literal("warm"),
	v.literal("direct"),
	v.literal("quiet")
);

export const generatedByValidator = v.union(
	v.literal("haiku_personalized"),
	v.literal("template_cold_start"),
	v.literal("template_fallback")
);

export const outreachProvenanceValidator = v.object({
	affirmation: v.optional(v.boolean()),
	generatedBy: v.optional(generatedByValidator),
	passedEvent: v.optional(v.union(v.literal("named"), v.literal("unnamed"))),
	patternContextUsed: v.optional(v.boolean()),
	reachUsed: v.optional(reachValidator),
	triggerReason: v.string(),
});

export type OutreachProvenance = Infer<typeof outreachProvenanceValidator>;

export const burstLevelValidator = v.union(
	v.literal("none"),
	v.literal("gentle"),
	v.literal("elevated")
);
export type BurstLevel = Infer<typeof burstLevelValidator>;

export const pendingBurstValidator = v.object({
	arrivals: v.optional(v.array(v.number())),
	dueAt: v.number(),
	level: burstLevelValidator,
	linkedAt: v.number(),
	support: v.boolean(),
	texts: v.array(v.string()),
});

export const replyCountValidator = v.object({
	count: v.number(),
	day: v.string(),
	emotionalProfileId: v.id("emotional_profiles"),
});
