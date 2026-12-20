import { vWorkflowId } from "@convex-dev/workflow";
import { vWorkIdValidator } from "@convex-dev/workpool";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { dailyQuoteSettingValidator } from "./dailyQuotes/validators";
import {
	anchorAnswerValidator,
	anchorKindValidator,
	eventAskedValidator,
} from "./followUps/anchors";
import { giftOfferMomentValidator } from "./gifts/offerSeasons";
import {
	bandValidator,
	lateRiskValidator,
	letterAimValidator,
	letterStatusValidator,
	optInValidator,
	poolValidator,
	reportReasonValidator,
	senderSeenValidator,
} from "./letters/validators";
import { specialtyValidator } from "./lib/specialties";
import {
	activityActionTypeValidator,
	chatModerationCategoryValidator,
	conversationRoleValidator,
	dataRetentionPreferenceValidator,
	domainValidator,
	escalationSourceValidator,
	exploreHiddenContinueValidator,
	explorePhaseValidator,
	followUpDecisionSourceValidator,
	followUpReasonCodeValidator,
	insightFeatureValidator,
	intakeRowAnswerValidators,
	licenceValidator,
	motionPreferenceValidator,
	platformValidator,
	profileCardValidator,
	quoteBackgroundFileValidator,
	quoteBackgroundInkValidator,
	quoteBackgroundKindValidator,
	quoteBackgroundValidator,
	resourceValidator,
	safeguardLevelValidator,
	sessionErrorCodeValidator,
	supportNeedValidator,
	talkIssueValidator,
	talkPeakValidator,
	trackLoudnessValidator,
	trackPeaksValidator,
	trackSoundValidator,
	triggerTypeValidator,
} from "./lib/validators";
import {
	talkDirectnessValidator,
	talkLookValidator,
	talkPaceValidator,
	talkViewValidator,
	voiceSlugValidator,
} from "./lib/voices";
import { memoryCostFeatureValidator } from "./memory/costPrices";
import {
	memoryItemEventValidator,
	memoryItemMomentValidator,
	memoryItemOriginValidator,
	memoryItemSourceValidator,
	memoryItemStatusValidator,
	memoryItemToolValidator,
	memoryItemTypeValidator,
} from "./memory/itemValidators";
import { profileLineValidator } from "./memory/profileValidators";
import { creditedAnswerValidator } from "./memory/toolOutcomes";
import {
	channelErrorKindValidator,
	channelPlanValidator,
	deliveryStatusValidator,
	emailChannelStatusValidator,
	followUpTierValidator,
	identityStatusValidator,
	inboundStatusValidator,
	linkSourceValidator,
	outreachChannelValidator,
	outreachContentValidator,
	outreachIntentValidator,
	outreachMomentValidator,
	outreachOutcomeValidator,
	outreachProvenanceValidator,
	outreachVariantsValidator,
	pendingBurstValidator,
	replyCountValidator,
	revokedReasonValidator,
	suppressedReasonValidator,
} from "./outreach/validators";
import {
	pieceFailureValidator,
	pieceOriginValidator,
	pieceRefusalKindValidator,
	pieceRefusalValidator,
	pieceSectionsValidator,
	songMetadataValidator,
	wordTimestampValidator,
} from "./pieces/validators";
import { milestoneDetailValidator } from "./streaks/milestones";

export default defineSchema({
	activity_log: defineTable({
		actionType: activityActionTypeValidator,
		count: v.number(),
		createdAt: v.number(),
		dayKey: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		updatedAt: v.number(),
	}).index("by_emotionalProfileId_and_dayKey_and_actionType", [
		"emotionalProfileId",
		"dayKey",
		"actionType",
	]),

	admin_audit_log: defineTable({
		action: v.union(
			v.literal("outreach_viewed"),
			v.literal("letter_viewed"),
			v.literal("memory_viewed"),
			v.literal("memory_backfill_planned"),
			v.literal("memory_backfill_started"),
			v.literal("memory_backfill_paused"),
			v.literal("memory_backfill_resumed")
		),
		adminClerkUserId: v.string(),
		at: v.number(),
		backfillId: v.optional(v.id("memory_backfills")),
		letterReviewId: v.optional(v.id("letter_reviews")),
		targetClerkUserId: v.optional(v.string()),
	})
		.index("by_target", ["targetClerkUserId", "at"])
		.index("by_admin", ["adminClerkUserId", "at"])
		.index("by_action_at", ["action", "at"])
		.index("by_action_target", ["action", "targetClerkUserId"]),

	age_declarations: defineTable({
		appVersion: v.optional(v.string()),
		dateOfBirth: v.string(),
		declaredAt: v.number(),
		platform: platformValidator,
		promptVersion: v.string(),
		source: v.literal("self"),
		surface: v.union(v.literal("xolacer_chat"), v.literal("letters")),
		userId: v.id("users"),
	}).index("by_user_declared", ["userId", "declaredAt"]),

	app_version_minimums: defineTable({
		minimum: v.union(v.string(), v.null()),
		platform: v.union(v.literal("ios"), v.literal("android")),
		updatedAt: v.number(),
		updatedBy: v.string(),
	}).index("by_platform", ["platform"]),

	audio_tracks: defineTable({
		active: v.boolean(),
		bestAt: v.optional(v.array(explorePhaseValidator)),
		durationSec: v.number(),
		editedBy: v.optional(v.string()),
		episodeNumber: v.optional(v.number()),
		family: v.union(v.literal("support"), v.literal("music")),
		featured: v.optional(v.boolean()),
		key: v.string(),

		licence: v.optional(licenceValidator),
		loudness: v.optional(trackLoudnessValidator),

		narrators: v.optional(v.array(v.string())),
		newUntil: v.optional(v.number()),
		peaks: v.optional(trackPeaksValidator),
		retiredAt: v.optional(v.number()),
		safetyReviewedAt: v.optional(v.number()),

		searchText: v.optional(v.string()),
		secondaryTopic: v.optional(v.string()),

		series: v.optional(v.string()),
		seriesTitle: v.optional(v.string()),
		sha256: v.string(),
		slug: v.string(),
		sound: v.optional(trackSoundValidator),
		sourceTags: v.array(v.string()),
		tags: v.array(v.string()),
		thumbhash: v.optional(v.string()),
		thumbKey: v.string(),
		thumbSha256: v.string(),
		tier: v.optional(v.number()),
		title: v.string(),
		topic: v.string(),
		transcript: v.optional(v.string()),
		updatedAt: v.optional(v.number()),
		whatItsFor: v.optional(v.string()),
	})
		.index("by_slug", ["slug"])
		.index("by_family_and_topic", ["family", "topic"])
		.index("by_family_and_secondaryTopic", ["family", "secondaryTopic"])
		.index("by_family_and_active", ["family", "active"])
		.index("by_active", ["active"])
		.index("by_active_and_newUntil", ["active", "newUntil"])
		.index("by_active_and_featured", ["active", "featured"])
		.index("by_family_and_active_and_durationSec", [
			"family",
			"active",
			"durationSec",
		])
		.index("by_thumbKey", ["thumbKey"])
		.searchIndex("search_searchText", {
			filterFields: ["active", "family"],
			searchField: "searchText",
		}),

	avatars: defineTable({
		isDefault: v.boolean(),
		key: v.string(),
		label: v.string(),
		order: v.number(),
		storageId: v.id("_storage"),
		tier: v.union(v.literal("free"), v.literal("premium")),
		url: v.string(),
	})
		.index("by_key", ["key"])
		.index("by_tier_order", ["tier", "order"]),

	badge_art: defineTable({
		artKey: v.string(),
		sha256: v.string(),
		storageId: v.id("_storage"),
		thumbhash: v.string(),
		updatedAt: v.number(),
	}).index("by_artKey", ["artKey"]),

	channel_identities: defineTable({
		awaitingReflection: v.optional(
			v.object({ cardId: v.id("follow_up_cards"), until: v.number() })
		),
		channel: outreachChannelValidator,
		country: v.optional(v.string()),
		displayHandle: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		externalId: v.string(),
		historyClearedAt: v.optional(v.number()),
		lastCrisisAt: v.optional(v.number()),
		lastInboundAt: v.optional(v.number()),
		linkedAt: v.number(),
		pendingBurst: v.optional(pendingBurstValidator),
		recentTurns: v.optional(
			v.array(
				v.object({
					at: v.number(),
					role: v.union(v.literal("person"), v.literal("xolace")),
					text: v.string(),
				})
			)
		),
		replyCount: v.optional(replyCountValidator),
		revokedAt: v.optional(v.number()),
		revokedReason: v.optional(revokedReasonValidator),
		screening: v.optional(v.object({ count: v.number(), until: v.number() })),
		// Dropped 48 h after the move, when Telegram no longer lets a bot
		// delete any of them.
		sentMessages: v.optional(
			v.array(v.object({ at: v.number(), id: v.string() }))
		),
		status: identityStatusValidator,
		telegramUserId: v.optional(v.string()),
		tokenIdentifier: v.string(),
		windowExpiresAt: v.optional(v.number()),
	})
		.index("by_channel_external", ["channel", "externalId"])
		.index("by_profile_channel", ["emotionalProfileId", "channel"])
		.index("by_profile_channel_status", [
			"emotionalProfileId",
			"channel",
			"status",
		])
		.index("by_status_revokedAt", ["status", "revokedAt"]),

	channel_link_tokens: defineTable({
		channel: outreachChannelValidator,
		consentLanguageVersion: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		expiresAt: v.number(),
		regionCode: v.optional(v.string()),
		source: v.optional(linkSourceValidator),
		tokenHash: v.string(),
		usedAt: v.optional(v.number()),
	})
		.index("by_hash", ["tokenHash"])
		.index("by_profile_channel", ["emotionalProfileId", "channel"]),

	channel_moved_messages: defineTable({
		channel: outreachChannelValidator,
		emotionalProfileId: v.id("emotional_profiles"),
		externalId: v.string(),
		movedAt: v.number(),
		sentMessages: v.array(v.object({ at: v.number(), id: v.string() })),
	}).index("by_profile_channel", ["emotionalProfileId", "channel"]),

	chat_moderation_events: defineTable({
		categories: v.array(chatModerationCategoryValidator),
		confidence: v.number(),
		conversationId: v.id("xolacer_conversations"),
		createdAt: v.number(),
		level: safeguardLevelValidator,
		modelVersion: v.string(),
		senderRole: conversationRoleValidator,
		streamMessageId: v.string(),
	})
		.index("by_conversation", ["conversationId"])
		.index("by_messageId", ["streamMessageId"]),

	clerk_user_deletions: defineTable({
		claimedAt: v.optional(v.number()),
		lastAttemptAt: v.number(),
		tokenIdentifier: v.string(),
	})
		.index("by_last_attempt", ["lastAttemptAt"])
		.index("by_token", ["tokenIdentifier"]),

	// Materialized rather than counted live because Convex has no `.count()`.
	cohort_weekly_counts: defineTable({
		computedAt: v.number(),
		counts: v.record(v.string(), v.number()),
		weekEnd: v.number(),
		weekStart: v.number(),
	}).index("by_weekStart", ["weekStart"]),

	compounding_stretches: defineTable({
		anchorBaseline: v.number(),
		domain: domainValidator,
		emotionalProfileId: v.id("emotional_profiles"),
		endedAt: v.optional(v.number()),
		followUpStartedAt: v.optional(v.number()),
		startedAt: v.number(),
		upsellShownAt: v.optional(v.number()),
	})
		.index("by_emotionalProfileId_and_domain_and_startedAt", [
			"emotionalProfileId",
			"domain",
			"startedAt",
		])
		.index("by_emotionalProfileId_and_endedAt", [
			"emotionalProfileId",
			"endedAt",
		]),

	consent_records: defineTable({
		consentLanguageVersion: v.string(),

		consentType: v.union(
			v.literal("reflection_pool_contribution"),
			v.literal("nudge_delivery"),
			v.literal("pattern_analysis"),
			v.literal("anonymized_research"),
			v.literal("voice_processing"),
			v.literal("therapy_summary_sharing"),
			v.literal("telegram_outreach"),
			v.literal("letters_receive")
		),

		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		grantedAt: v.optional(v.number()),
		revokedAt: v.optional(v.number()),

		status: v.union(v.literal("granted"), v.literal("revoked")),
	}).index("by_profile_type", [
		"emotionalProfileId",
		"consentType",
		"createdAt",
	]),

	conversation_ratings: defineTable({
		conversationId: v.id("xolacer_conversations"),
		createdAt: v.number(),
		raterProfileId: v.id("emotional_profiles"),
		rating: v.number(),
		updatedAt: v.number(),
		xolacerProfileId: v.id("emotional_profiles"),
	})
		.index("by_conversation", ["conversationId"])
		.index("by_rater", ["raterProfileId"])
		.index("by_xolacer", ["xolacerProfileId"]),

	credit_goodwill_grants: defineTable({
		adminClerkUserId: v.string(),
		createdAt: v.number(),
		credits: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		reason: v.string(),
		requestId: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_requestId", ["requestId"]),

	credit_holds: defineTable({
		chargeId: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		kind: v.literal("piece"),
		purchasedChargeId: v.optional(v.string()),
		purchasedReserved: v.optional(v.number()),
		reserved: v.number(),
		startedAt: v.number(),
		subject: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_kind_and_subject", ["kind", "subject"])
		.index("by_kind_and_startedAt", ["kind", "startedAt"]),

	credit_pack_events: defineTable({
		eventId: v.string(),
		outcome: v.union(
			v.literal("granted"),
			v.literal("already_granted"),
			v.literal("not_grantable")
		),
		receivedAt: v.number(),
	}).index("by_eventId", ["eventId"]),

	credit_pack_grants: defineTable({
		credits: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		eventId: v.optional(v.string()),
		grantedAt: v.number(),
		productId: v.string(),
		source: v.union(v.literal("webhook"), v.literal("claim")),
		transactionId: v.string(),
	})
		.index("by_transactionId", ["transactionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	credit_pack_refunds: defineTable({
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		eventId: v.string(),
		giftId: v.optional(v.id("gifts")),
		owed: v.optional(v.number()),
		productId: v.string(),
		refundedAt: v.number(),
		requested: v.number(),
		takenBack: v.number(),
		transactionId: v.string(),
	})
		.index("by_transactionId", ["transactionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_emotionalProfileId_and_giftId", ["emotionalProfileId", "giftId"])
		.index("by_emotionalProfileId_owed", ["emotionalProfileId", "owed"]),

	daily_quote_pushes: defineTable({
		dueAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		ignored: v.number(),
		lastOutreachId: v.optional(v.id("outreach")),
		lastQuoteId: v.optional(v.id("daily_quotes")),
		lastSentAt: v.optional(v.number()),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_due", ["dueAt"]),

	daily_quotes: defineTable({
		createdAt: v.number(),

		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),

		isPremium: v.boolean(),

		keptBackground: v.optional(v.string()),

		openedAt: v.optional(v.number()),

		// DEPRECATED(remove-after: app >= 1.10.0): the "not_today" literal only —
		// #303 ships no control for it, so no client writes it any more. Narrowing
		// the union NOW makes an old binary's react({reaction:"not_today"}) fail
		// argument validation: the button breaks visibly, it does not degrade. The
		// 9 existing rows stay; the toggle renders off and the first tap overwrites.
		reaction: v.optional(
			v.union(v.literal("resonates"), v.literal("not_today"))
		),
		repliedAt: v.optional(v.number()),

		reply: v.optional(v.string()),

		replyModeration: v.optional(
			v.object({
				categories: v.array(v.string()),
				checkedAt: v.number(),
				flagged: v.boolean(),
				unavailable: v.optional(v.boolean()),
			})
		),

		savedAt: v.optional(v.number()),

		sessionContextIds: v.optional(v.array(v.id("sessions"))),

		text: v.string(),

		title: v.optional(v.string()),

		type: v.union(v.literal("session"), v.literal("curated")),
	})
		.index("by_profile_date", ["emotionalProfileId", "date"])

		.index("by_profile_date_type", ["emotionalProfileId", "date", "type"])

		.index("by_profile_saved", ["emotionalProfileId", "savedAt"]),

	email_channel_states: defineTable({
		changedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		status: emailChannelStatusValidator,
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_status", ["status"]),

	emotional_metadata: defineTable({
		aiRequiresFollowUp: v.optional(v.boolean()),
		classifierVersion: v.string(),

		createdAt: v.number(),

		emotionalProfileId: v.id("emotional_profiles"),

		// @convex-dev/rag has no in-place importance setter: every change re-embeds.
		episodicImportance: v.optional(v.number()),

		episodicMatchKeys: v.optional(v.array(v.string())),

		episodicScore: v.optional(v.number()),

		episodicTopScore: v.optional(v.number()),

		followUpReason: v.optional(v.string()),
		followUpReasonCode: v.optional(followUpReasonCodeValidator),

		granularLabel: v.optional(v.string()),

		initialConfidence: v.optional(v.number()),

		intensity: v.number(),
		memoryProfileVersion: v.optional(v.number()),
		noFollowUpReason: v.optional(v.string()),

		primaryEmotion: v.string(),

		primaryEmotionConfidence: v.number(),

		profileVersion: v.optional(v.number()),

		reclassifiedAt: v.optional(v.number()),

		riskFlag: v.boolean(),

		safeguardLevel: v.optional(safeguardLevelValidator),
		safeguardTrigger: v.optional(triggerTypeValidator),

		secondaryEmotion: v.optional(v.string()),
		sessionId: v.id("sessions"),

		specificity: v.number(),

		suggestedSpecialty: v.optional(specialtyValidator),

		supportNeed: v.optional(supportNeedValidator),

		temporalContext: v.optional(
			v.union(
				v.literal("past_focused"),
				v.literal("present_focused"),
				v.literal("future_focused")
			)
		),

		thematicTags: v.array(v.string()),

		userLanguageTags: v.array(v.string()),
	})
		.index("by_profile_emotion", ["emotionalProfileId", "primaryEmotion"])

		.index("by_profile_theme", ["emotionalProfileId"])

		.index("by_profile_createdAt", ["emotionalProfileId", "createdAt"])

		.index("by_classifier_version", ["classifierVersion"])

		.index("by_risk", ["riskFlag", "createdAt"])

		.index("by_session", ["sessionId"])

		.index("by_createdAt", ["createdAt"]),

	emotional_profiles: defineTable({
		achievementPushCheck: v.optional(v.id("_scheduled_functions")),
		achievementsBackfilledAt: v.optional(v.number()),
		averageSessionDuration: v.optional(v.number()),
		brokenStreak: v.optional(
			v.object({ lastCoveredDay: v.string(), streak: v.number() })
		),

		createdAt: v.number(),
		creditPackRefundsFlaggedAt: v.optional(v.number()),
		creditsMonthOf: v.optional(v.string()),

		currentSemanticProfileId: v.optional(v.id("semantic_profiles")),

		currentStreak: v.number(),

		dataWipeInProgress: v.optional(v.boolean()),
		daysShowedUp: v.optional(v.number()),
		dictationDailyResetAt: v.optional(v.number()),

		dictationDailySecondsUsed: v.optional(v.number()),

		dominantEmotionTags: v.array(v.string()),
		erasedAt: v.optional(v.number()),

		firstSessionAt: v.optional(v.number()),
		freezeAckedDay: v.optional(v.string()),

		frequentWords: v.optional(
			v.array(v.object({ count: v.number(), word: v.string() }))
		),

		insightsRunAt: v.optional(v.number()),

		lastConsolidationAt: v.optional(v.number()),

		lastSessionAt: v.optional(v.number()),
		lastShowedUpDay: v.optional(v.string()),
		lastTelegramCrisisAt: v.optional(v.number()),

		longestStreak: v.optional(v.number()),
		onboardingComplete: v.boolean(),

		pendingKindlingSessionId: v.optional(v.id("sessions")),

		savedQuoteCount: v.optional(v.number()),

		sessionCount: v.number(),

		sparkBalance: v.optional(v.number()),
		sparksEarned: v.optional(v.number()),

		streakFreezes: v.optional(v.number()),
		streakRevivedDay: v.optional(v.string()),

		streakSavers: v.optional(v.number()),
		/**
		 * @deprecated Weekly talk time's marker (#596), unused since credits
		 * refill monthly (#966); `creditsMonthOf` replaced it.
		 */
		// DEPRECATED(remove-after: data): nothing reads or writes it; drop once no row carries it (DEPRECATIONS.md).
		talkWeekOf: v.optional(v.string()),

		typicalUsagePattern: v.optional(
			v.object({
				dayOfWeek: v.number(),
				hourOfDay: v.number(),
			})
		),

		unlockedDomains: v.optional(
			v.array(v.object({ at: v.number(), domain: domainValidator }))
		),
		updatedAt: v.number(),

		ventDailyMinutesUsed: v.optional(v.number()),
		ventDailyResetAt: v.optional(v.number()),
	}).index("by_creditPackRefundsFlaggedAt", ["creditPackRefundsFlaggedAt"]),

	escalation_events: defineTable({
		actionTaken: v.union(
			v.literal("resources_shown"),
			v.literal("warm_handoff_offered"),
			v.literal("crisis_line_presented"),
			v.literal("session_redirected")
		),

		createdAt: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		followUpCardId: v.optional(v.id("follow_up_cards")),
		inboundEventId: v.optional(v.id("inbound_events")),

		resourcesPresented: v.array(v.union(v.string(), resourceValidator)),
		reviewedAt: v.optional(v.number()),

		reviewedBy: v.optional(v.string()),

		reviewedByHuman: v.boolean(),
		reviewerNotes: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),

		source: v.optional(escalationSourceValidator),

		triggerConfidence: v.number(),

		triggerEvidence: v.string(),

		triggerType: v.union(
			v.literal("explicit_crisis_language"),
			v.literal("implicit_risk_language"),
			v.literal("pattern_escalation"),
			v.literal("crisis_keywords"),
			v.literal("user_requested")
		),

		userResponse: v.optional(
			v.union(
				v.literal("engaged"),
				v.literal("dismissed"),
				v.literal("no_response")
			)
		),
	})
		.index("by_profile", ["emotionalProfileId", "createdAt"])

		.index("by_session", ["sessionId"])

		.index("by_card", ["followUpCardId"])

		.index("by_review_status", ["reviewedByHuman", "createdAt"])

		.index("by_trigger_type", ["triggerType", "createdAt"]),

	event_check_ins: defineTable({
		date: v.string(),
		dueAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		itemId: v.id("memory_items"),
		kind: v.optional(v.literal("day_after")),
	})
		.index("by_dueAt", ["dueAt"])
		.index("by_itemId", ["itemId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_emotionalProfileId_and_kind_and_dueAt", [
			"emotionalProfileId",
			"kind",
			"dueAt",
		]),

	exercises: defineTable({
		active: v.boolean(),

		createdAt: v.number(),

		estimatedMinutes: v.number(),

		intensityRange: v.object({
			max: v.number(),
			min: v.number(),
		}),

		steps: v.array(
			v.object({
				breathCycles: v.optional(v.number()),
				breathPattern: v.optional(
					v.union(
						v.literal("physiological_sigh"),
						v.literal("extended_exhale"),
						v.literal("slow_exhale")
					)
				),
				content: v.string(),
				defaultContent: v.optional(v.string()),
				durationSeconds: v.optional(v.number()),
				hapticIntensity: v.optional(
					v.union(v.literal("light"), v.literal("medium"), v.literal("heavy"))
				),
				order: v.number(),
				promptMaxSeconds: v.optional(v.number()),
				promptPlaceholder: v.optional(v.string()),
				slotKeys: v.optional(v.array(v.string())),
				syncToBreath: v.optional(v.boolean()),
				type: v.union(
					v.literal("text"),
					v.literal("timer"),
					v.literal("prompt"),
					v.literal("breath"),
					v.literal("haptic"),
					v.literal("private_prompt")
				),
			})
		),

		targetEmotions: v.array(v.string()),
		title: v.string(),

		type: v.union(
			v.literal("breathing"),
			v.literal("body_scan"),
			v.literal("grounding"),
			v.literal("self_compassion"),
			v.literal("cognitive_reframe"),
			v.literal("visualization"),
			v.literal("journaling_prompt")
		),
		updatedAt: v.number(),
	})
		.index("by_active", ["active"])
		.index("by_title", ["title"]),

	feedback: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		selectedOption: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),
		text: v.optional(v.string()),
		turnIndex: v.optional(v.number()),
		type: v.union(
			v.literal("general"),
			v.literal("mood_heavier"),
			v.literal("mood_unsure"),
			v.literal("mirror_miss"),
			v.literal("gave_up")
		),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_profile_and_created", ["emotionalProfileId", "createdAt"])
		.index("by_profile_and_type_and_created", [
			"emotionalProfileId",
			"type",
			"createdAt",
		]),

	follow_up_cards: defineTable({
		anchorAnswer: v.optional(anchorAnswerValidator),
		anchorDate: v.optional(v.string()),
		anchorItemId: v.optional(v.id("memory_items")),
		anchorKind: v.optional(anchorKindValidator),
		anchorQuestion: v.optional(v.string()),
		anchorQuestionAfter: v.optional(v.string()),

		cardText: v.string(),

		compoundingDomain: v.optional(domainValidator),

		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		escalationDerived: v.boolean(),
		firstShownAt: v.optional(v.number()),
		fittingTools: v.optional(v.array(v.id("memory_items"))),
		helpedNote: v.optional(
			v.object({
				at: v.number(),
				kept: v.optional(v.array(v.id("memory_items"))),
				revised: v.optional(v.array(v.id("memory_items"))),
			})
		),
		helpedPick: v.optional(
			v.object({ at: v.number(), itemId: v.id("memory_items") })
		),
		helpedPickUndone: v.optional(
			v.object({ at: v.number(), itemId: v.id("memory_items") })
		),
		nudgeAt: v.optional(v.number()),
		readyAt: v.optional(v.number()),
		resolvedAt: v.optional(v.number()),

		sessionId: v.id("sessions"),
		shownAt: v.optional(v.number()),

		status: v.union(
			v.literal("pending"),
			v.literal("ready"),
			v.literal("shown"),
			v.literal("resolved"),
			v.literal("expired"),
			v.literal("superseded")
		),

		tier: v.union(
			v.literal("acute"),
			v.literal("elevated"),
			v.literal("standard")
		),
		toolStarted: v.optional(
			v.object({
				at: v.number(),
				creditedAt: v.optional(v.number()),
				itemId: v.id("memory_items"),
			})
		),

		userResponse: v.optional(
			v.union(
				v.literal("lighter"),
				v.literal("still_here"),
				v.literal("heavier"),
				v.literal("processed"),
				v.literal("vent"),
				v.literal("dismissed")
			)
		),

		workflowId: vWorkflowId,
	})
		.index("by_profile_status", ["emotionalProfileId", "status", "createdAt"])

		.index("by_profile_resolvedAt", ["emotionalProfileId", "resolvedAt"])

		.index("by_profile_created", ["emotionalProfileId", "createdAt"])

		.index("by_profile_escalation_status", [
			"emotionalProfileId",
			"escalationDerived",
			"status",
		])

		.index("by_workflow", ["workflowId"])

		.index("by_session", ["sessionId"]),

	follow_up_responses: defineTable({
		cardId: v.id("follow_up_cards"),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		heavierChoice: v.optional(
			v.union(
				v.literal("crisis_resources"),
				v.literal("music"),
				v.literal("support_audio"),
				v.literal("library")
			)
		),
		reflectionText: v.optional(v.string()),
		shareRequested: v.boolean(),
		shareScheduledAt: v.optional(v.number()),
		updatedAt: v.number(),
	})
		.index("by_card", ["cardId"])
		.index("by_profile_created", ["emotionalProfileId", "createdAt"]),

	frozen_days: defineTable({
		createdAt: v.number(),
		dayKey: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	}).index("by_emotionalProfileId_and_dayKey", [
		"emotionalProfileId",
		"dayKey",
	]),

	gift_offers: defineTable({
		dismissedAt: v.optional(v.number()),
		moment: giftOfferMomentValidator,
		openedAt: v.optional(v.number()),
		profileId: v.id("emotional_profiles"),
		seasonKey: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),
		shownAt: v.number(),
	}).index("by_profileId_and_shownAt", ["profileId", "shownAt"]),

	gift_signature_checks: defineTable({
		checkedAt: v.number(),
		expiresAt: v.number(),
		hash: v.string(),
		profileId: v.id("emotional_profiles"),
	}).index("by_profileId_and_hash", ["profileId", "hash"]),

	gifts: defineTable({
		cancelledAt: v.optional(v.number()),
		cancelledBy: v.optional(v.string()),
		claimedAt: v.optional(v.number()),
		claimerProfileId: v.optional(v.id("emotional_profiles")),
		code: v.string(),
		createdAt: v.number(),
		credits: v.optional(v.number()),
		eventId: v.optional(v.string()),
		giverProfileId: v.optional(v.id("emotional_profiles")),
		kind: v.union(v.literal("credits"), v.literal("plus_month")),
		name: v.optional(v.string()),
		note: v.optional(v.string()),
		plusGrant: v.optional(
			v.union(
				v.object({
					attempts: v.number(),
					endsAt: v.number(),
					nextTryAt: v.number(),
					state: v.union(
						v.literal("trying"),
						v.literal("granted"),
						v.literal("stopped"),
						v.literal("revoking")
					),
					wasGranted: v.optional(v.boolean()),
				}),
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("waiting"),
				}),
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("refunded"),
					wasGranted: v.optional(v.boolean()),
				}),
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("forfeited"),
				})
			)
		),
		productId: v.string(),
		refundedAt: v.optional(v.number()),
		source: v.union(v.literal("webhook"), v.literal("app")),
		status: v.union(
			v.literal("unclaimed"),
			v.literal("claimed"),
			v.literal("cancelled"),
			v.literal("refunded")
		),
		transactionId: v.string(),
	})
		.index("by_code", ["code"])
		.index("by_transactionId", ["transactionId"])
		// eslint-disable-next-line @convex-dev/no-duplicate-indexes
		.index("by_giverProfileId", ["giverProfileId"])
		.index("by_giverProfileId_and_refundedAt", ["giverProfileId", "refundedAt"])
		// eslint-disable-next-line @convex-dev/no-duplicate-indexes
		.index("by_claimerProfileId", ["claimerProfileId"])
		.index("by_plusGrantState", ["plusGrant.state"])
		.index("by_claimer_and_plusGrant", [
			"claimerProfileId",
			"plusGrant.state",
			"plusGrant.endsAt",
		])
		.index("by_claimer_and_plusGrant_claimedAt", [
			"claimerProfileId",
			"plusGrant.state",
			"claimedAt",
		]),

	// The browser's encoder makes different bytes than the scripts' sharp, so a
	// re-dropped source would otherwise always look like a new image.
	image_sources: defineTable({
		sourceSha256: v.string(),
		webpSha256: v.string(),
	}).index("by_webpSha256_and_sourceSha256", ["webpSha256", "sourceSha256"]),

	import_items: defineTable({
		action: v.union(
			v.literal("rejected"),
			v.literal("changed"),
			v.literal("new"),
			v.literal("unchanged")
		),
		attempt: v.optional(v.number()),
		baseVersion: v.optional(v.string()),
		changes: v.optional(
			v.array(
				v.object({
					after: v.optional(v.string()),
					before: v.optional(v.string()),
					field: v.string(),
					long: v.optional(v.boolean()),
				})
			)
		),
		failure: v.optional(v.object({ message: v.string(), step: v.string() })),
		media: v.optional(
			v.array(
				v.object({
					bytes: v.number(),
					kind: v.union(
						v.literal("audio"),
						v.literal("cover"),
						v.literal("thumb")
					),
					name: v.string(),
				})
			)
		),
		payload: v.optional(v.string()),
		phase: v.number(),
		rejection: v.optional(v.string()),
		runId: v.id("import_runs"),
		skipped: v.boolean(),
		slug: v.string(),
		status: v.optional(
			v.union(
				v.literal("queued"),
				v.literal("processing"),
				v.literal("live"),
				v.literal("needs_review"),
				v.literal("draft"),
				v.literal("retired"),
				v.literal("failed")
			)
		),
		step: v.optional(v.string()),
		title: v.string(),
		type: v.union(
			v.literal("source"),
			v.literal("entry"),
			v.literal("hub"),
			v.literal("narration"),
			v.literal("topic"),
			v.literal("track")
		),
		uploads: v.optional(
			v.array(v.object({ bytes: v.number(), key: v.string() }))
		),
		warnings: v.optional(v.array(v.string())),
		workflowId: v.optional(vWorkflowId),
	}).index("by_runId_and_status_and_phase", ["runId", "status", "phase"]),

	import_runs: defineTable({
		appliedAt: v.optional(v.number()),
		counts: v.object({
			changed: v.number(),
			new: v.number(),
			rejected: v.number(),
			unchanged: v.number(),
		}),
		createdBy: v.string(),
		createdByName: v.string(),
		failed: v.number(),
		files: v.string(),
		finishedAt: v.optional(v.number()),
		inFlight: v.number(),
		number: v.number(),
		state: v.union(
			v.literal("uploading"),
			v.literal("review"),
			v.literal("applying"),
			v.literal("done"),
			v.literal("discarded")
		),
		target: v.union(v.literal("library"), v.literal("audio")),
	}).index("by_number", ["number"]),

	inbound_events: defineTable({
		channel: outreachChannelValidator,
		externalId: v.string(),
		linkTokenHash: v.optional(v.string()),
		payload: v.any(),
		providerEventId: v.string(),
		receivedAt: v.number(),
		requeuedAt: v.optional(v.number()),
		status: inboundStatusValidator,
		workId: v.optional(vWorkIdValidator),
	})
		.index("by_channel_event", ["channel", "providerEventId"])
		.index("by_channel_external", ["channel", "externalId"])
		.index("by_status_received", ["status", "receivedAt"])
		.index("by_received", ["receivedAt"]),

	insight_waitlist: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		feature: insightFeatureValidator,
		joinedAt: v.number(),
	}).index("by_profile_feature", ["emotionalProfileId", "feature"]),

	intake_responses: defineTable({
		completedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		intakeVersion: v.number(),

		...intakeRowAnswerValidators,
	}).index("by_profile", ["emotionalProfileId"]),

	letter_blocks: defineTable({
		cause: v.union(v.literal("hide"), v.literal("report")),
		createdAt: v.number(),
		recipientProfileId: v.id("emotional_profiles"),
		senderProfileId: v.id("emotional_profiles"),
	})
		.index("by_pair", ["recipientProfileId", "senderProfileId"])
		.index("by_sender", ["senderProfileId"]),

	letter_profiles: defineTable({
		aim: v.optional(letterAimValidator),
		band: v.optional(bandValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		language: v.optional(v.string()),
		lastReceivedAt: v.number(),
		lastSentDay: v.optional(v.string()),
		lateRisk: v.optional(lateRiskValidator),
		locale: v.optional(v.string()),
		metadataAt: v.optional(v.number()),
		optIn: v.optional(optInValidator),
		optInAt: v.optional(v.number()),
		pausedBy: v.optional(v.union(v.literal("strikes"), v.literal("admin"))),
		pausedUntil: v.optional(v.number()),
		pool: poolValidator,
		poolCheckAt: v.optional(v.number()),
		tiebreak: v.number(),
		unopenedLetterId: v.optional(v.id("letters")),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_pool_check", ["poolCheckAt"])
		.index("by_pool_aim", [
			"pool",
			"language",
			"aim",
			"band",
			"lastReceivedAt",
			"tiebreak",
		])
		.index("by_pool_band", [
			"pool",
			"language",
			"band",
			"lastReceivedAt",
			"tiebreak",
		])
		.index("by_paused_until", ["pausedUntil"]),

	letter_reviews: defineTable({
		createdAt: v.number(),
		decidedAt: v.optional(v.number()),
		decidedBy: v.optional(v.string()),
		kind: v.union(v.literal("held"), v.literal("report")),
		letterId: v.id("letters"),
		reason: v.optional(reportReasonValidator),
		reporterProfileId: v.optional(v.id("emotional_profiles")),
		senderProfileId: v.optional(v.id("emotional_profiles")),
		state: v.union(
			v.literal("open"),
			v.literal("confirmed"),
			v.literal("dismissed")
		),
	})
		.index("by_state_created", ["state", "createdAt"])
		.index("by_letter", ["letterId"])
		.index("by_reporter", ["reporterProfileId"])
		.index("by_sender", ["senderProfileId"])
		.index("by_decided", ["decidedAt"]),

	letter_stats: defineTable({
		invite: v.boolean(),
		updatedAt: v.number(),
	}),

	letter_strikes: defineTable({
		at: v.number(),
		cause: v.union(v.literal("held"), v.literal("report")),
		reviewId: v.id("letter_reviews"),
		senderProfileId: v.id("emotional_profiles"),
	})
		.index("by_sender_at", ["senderProfileId", "at"])
		.index("by_at", ["at"]),

	letters: defineTable({
		acknowledgedAt: v.optional(v.number()),
		aim: v.optional(letterAimValidator),
		checkedAt: v.optional(v.number()),
		createdAt: v.number(),
		heldLate: v.optional(v.boolean()),
		hiddenAt: v.optional(v.number()),
		language: v.string(),
		openedAt: v.optional(v.number()),
		receivedAt: v.optional(v.number()),
		recheckCount: v.optional(v.number()),
		recheckDueAt: v.optional(v.number()),
		recipientProfileId: v.optional(v.id("emotional_profiles")),
		reportedAt: v.optional(v.number()),
		senderProfileId: v.optional(v.id("emotional_profiles")),
		senderSeen: v.optional(senderSeenValidator),
		status: letterStatusValidator,
		text: v.string(),
		textHash: v.optional(v.string()),
		wipedSenderProfileId: v.optional(v.id("emotional_profiles")),
	})
		.index("by_sender_created", ["senderProfileId", "createdAt"])
		.index("by_sender_status", ["senderProfileId", "status"])
		.index("by_sender_hash", ["senderProfileId", "textHash"])
		.index("by_recipient_received", ["recipientProfileId", "receivedAt"])
		.index("by_status_checked", ["status", "checkedAt"])
		.index("by_received", ["receivedAt"])
		.index("by_wiped_sender", ["wipedSenderProfileId"]),

	library_entries: defineTable({
		active: v.boolean(),
		consentRecordedAt: v.optional(v.number()),
		contentNote: v.optional(v.string()),
		cover512Key: v.optional(v.string()),
		cover1280Key: v.optional(v.string()),
		coverKey: v.optional(v.string()),
		coverThumbhash: v.optional(v.string()),
		coverUrl: v.optional(v.string()),
		dek: v.string(),
		editedBy: v.optional(v.string()),
		kind: v.union(
			v.literal("explainer"),
			v.literal("advice"),
			v.literal("story")
		),
		lastReviewedAt: v.number(),
		newUntil: v.optional(v.number()),
		primarySubject: v.string(),
		publishedAt: v.optional(v.number()),
		readMin: v.number(),
		reflectPrompt: v.optional(v.string()),
		retiredAt: v.optional(v.number()),
		retrievedAt: v.optional(v.number()),
		reuse: v.union(
			v.literal("verbatim"),
			v.literal("adapted"),
			v.literal("original")
		),
		safetyReviewedAt: v.optional(v.number()),
		searchText: v.optional(v.string()),
		sha256: v.optional(v.string()),
		slug: v.string(),
		storyDescriptor: v.optional(v.string()),
		title: v.string(),
		updatedAt: v.optional(v.number()),
	})
		.index("by_slug", ["slug"])
		.index("by_active_and_kind", ["active", "kind"])
		.index("by_active_and_readMin", ["active", "readMin"])
		.searchIndex("search_searchText", {
			filterFields: ["active"],
			searchField: "searchText",
		}),

	library_entry_audio: defineTable({
		active: v.boolean(),
		durationSec: v.number(),
		entryId: v.id("library_entries"),
		key: v.string(),
		previewKey: v.string(),
		sha256: v.string(),
		title: v.optional(v.string()),
	}).index("by_entryId", ["entryId"]),

	library_entry_bodies: defineTable({
		entryId: v.id("library_entries"),
		markdown: v.string(),
	}).index("by_entryId", ["entryId"]),

	library_entry_facets: defineTable({
		axis: v.string(),
		entryId: v.id("library_entries"),
		slug: v.string(),
	})
		.index("by_entryId", ["entryId"])
		.index("by_axis_and_slug", ["axis", "slug"]),

	library_entry_sources: defineTable({
		author: v.optional(v.string()),
		entryId: v.id("library_entries"),
		order: v.number(),
		pageTitle: v.string(),
		pageUrl: v.optional(v.string()),
		retrievedAt: v.optional(v.number()),
		sourceId: v.id("library_sources"),
	}).index("by_entryId_and_order", ["entryId", "order"]),

	library_entry_totals: defineTable({
		entryId: v.id("library_entries"),
		helped: v.number(),
		views: v.number(),
	}).index("by_entryId", ["entryId"]),

	library_entry_transcripts: defineTable({
		entryId: v.id("library_entries"),
		text: v.string(),
	}).index("by_entryId", ["entryId"]),

	library_hubs: defineTable({
		active: v.boolean(),
		cover1280Key: v.optional(v.string()),
		coverKey: v.optional(v.string()),
		coverThumbhash: v.optional(v.string()),
		coverUrl: v.optional(v.string()),
		editedBy: v.optional(v.string()),
		intro: v.string(),
		items: v.array(
			v.union(
				v.object({
					entryId: v.id("library_entries"),
					kind: v.literal("entry"),
				}),
				v.object({
					audioTrackId: v.id("audio_tracks"),
					kind: v.literal("audio"),
				})
			)
		),
		retiredAt: v.optional(v.number()),
		sha256: v.optional(v.string()),
		slug: v.string(),
		title: v.string(),
		updatedAt: v.optional(v.number()),
	})
		.index("by_slug", ["slug"])
		.index("by_active", ["active"]),

	library_reads: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		entryId: v.id("library_entries"),
		finishedAt: v.optional(v.number()),
		helped: v.boolean(),
		lastReadAt: v.optional(v.number()),
		position: v.optional(v.number()),
		saved: v.boolean(),
		savedAt: v.optional(v.number()),
		viewedAt: v.optional(v.number()),
	})
		.index("by_emotionalProfileId_and_entryId", [
			"emotionalProfileId",
			"entryId",
		])
		.index("by_emotionalProfileId_and_saved_and_savedAt", [
			"emotionalProfileId",
			"saved",
			"savedAt",
		])
		.index("by_emotionalProfileId_and_finishedAt_and_lastReadAt", [
			"emotionalProfileId",
			"finishedAt",
			"lastReadAt",
		]),

	library_sources: defineTable({
		attributionText: v.string(),
		dropBrandingIfAdapted: v.boolean(),
		editedBy: v.optional(v.string()),
		licence: v.string(),
		logoUrl: v.optional(v.string()),
		name: v.string(),
		permission: v.union(
			v.literal("not_required"),
			v.literal("granted"),
			v.literal("pending")
		),
		refreshDays: v.optional(v.number()),
		sha256: v.optional(v.string()),
		slug: v.string(),
		updatedAt: v.optional(v.number()),
		url: v.optional(v.string()),
	}).index("by_slug", ["slug"]),

	listen_progress: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		finishedAt: v.optional(v.number()),
		positionSec: v.number(),
		trackId: v.id("audio_tracks"),
		updatedAt: v.number(),
	})
		.index("by_emotionalProfileId_and_trackId", [
			"emotionalProfileId",
			"trackId",
		])
		.index("by_emotionalProfileId_and_finishedAt_and_updatedAt", [
			"emotionalProfileId",
			"finishedAt",
			"updatedAt",
		]),

	memory_backfill_users: defineTable({
		after: v.optional(v.number()),
		backfillId: v.id("memory_backfills"),
		emotionalProfileId: v.id("emotional_profiles"),
		sessions: v.number(),
		sessionsDone: v.number(),
		state: v.union(
			v.literal("counting"),
			v.literal("waiting"),
			v.literal("done"),
			v.literal("skipped")
		),
	})
		.index("by_backfillId_and_state", ["backfillId", "state"])
		.index("by_backfillId_and_emotionalProfileId", [
			"backfillId",
			"emotionalProfileId",
		])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	memory_backfills: defineTable({
		calls: v.number(),
		chain: v.number(),
		createdAt: v.number(),
		estimate: v.object({
			embeddingTokens: v.number(),
			inputTokens: v.number(),
			nanos: v.number(),
			outputTokens: v.number(),
		}),
		findCursor: v.optional(v.string()),
		finishedAt: v.optional(v.number()),
		lastError: v.optional(v.string()),
		requestedBy: v.optional(v.string()),
		scope: v.union(v.literal("active"), v.literal("users")),
		sessions: v.number(),
		sessionsDone: v.number(),
		since: v.number(),
		startedAt: v.optional(v.number()),
		state: v.union(
			v.literal("finding"),
			v.literal("counting"),
			v.literal("ready"),
			v.literal("running"),
			v.literal("paused"),
			v.literal("stalled"),
			v.literal("done")
		),
		stepChain: v.optional(v.number()),
		until: v.number(),
		users: v.number(),
		usersDone: v.number(),
		usersSkipped: v.optional(v.number()),
	}).index("by_state", ["state"]),

	memory_cost_events: defineTable({
		cacheReadTokens: v.number(),
		cacheWriteTokens: v.number(),
		costNanos: v.union(v.number(), v.null()),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		eventKey: v.string(),
		feature: memoryCostFeatureValidator,
		inputTokens: v.number(),
		model: v.string(),
		outputTokens: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	})
		.index("by_eventKey", ["eventKey"])
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_createdAt", ["createdAt"]),

	memory_cost_months: defineTable({
		calls: v.number(),
		costNanos: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		feature: memoryCostFeatureValidator,
		inputTokens: v.number(),
		model: v.string(),
		month: v.string(),
		outputTokens: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	}).index("by_emotionalProfileId_and_month_and_tier_and_feature_and_model", [
		"emotionalProfileId",
		"month",
		"tier",
		"feature",
		"model",
	]),

	memory_cost_totals: defineTable({
		calls: v.number(),
		costNanos: v.number(),
		feature: memoryCostFeatureValidator,
		inputTokens: v.number(),
		model: v.string(),
		month: v.string(),
		outputTokens: v.number(),
		shard: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	}).index("by_month_and_tier_and_feature_and_model_and_shard", [
		"month",
		"tier",
		"feature",
		"model",
		"shard",
	]),

	memory_do_not_record: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		forgetId: v.optional(v.id("memory_forgets")),
		itemText: v.optional(v.string()),
		quote: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),
		text: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_forgetId", ["forgetId"]),

	memory_forgets: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		itemIds: v.array(v.id("memory_items")),
		purgeAt: v.number(),
		sessionIds: v.array(v.id("sessions")),
		text: v.string(),
		workflowId: v.optional(vWorkflowId),
	}).index("by_emotionalProfileId_and_purgeAt", [
		"emotionalProfileId",
		"purgeAt",
	]),

	memory_item_extractions: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		extractedAt: v.number(),
		sessionId: v.id("sessions"),
		throughSeq: v.optional(v.number()),
	})
		.index("by_sessionId", ["sessionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	memory_item_queue: defineTable({
		backfill: v.optional(v.boolean()),
		emotionalProfileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
	})
		.index("by_sessionId", ["sessionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	memory_items: defineTable({
		askedAfter: v.optional(eventAskedValidator),
		chainId: v.optional(v.id("memory_items")),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		event: v.optional(memoryItemEventValidator),
		expiresAt: v.optional(v.number()),
		forgetId: v.optional(v.id("memory_forgets")),
		importance: v.number(),
		lastSeenAt: v.number(),
		lastSightedIn: v.optional(v.id("sessions")),
		latest: v.boolean(),
		moment: v.optional(memoryItemMomentValidator),
		origin: memoryItemOriginValidator,
		quote: v.optional(v.string()),
		seenOn: v.optional(v.array(v.string())),
		sessionId: v.optional(v.id("sessions")),
		sightings: v.number(),
		source: memoryItemSourceValidator,
		status: memoryItemStatusValidator,
		text: v.string(),
		tool: v.optional(memoryItemToolValidator),
		type: memoryItemTypeValidator,
		usedAt: v.optional(v.number()),
		version: v.number(),
	})
		.index("by_emotionalProfileId_and_latest", ["emotionalProfileId", "latest"])
		.index("by_emotionalProfileId_and_type_and_latest", [
			"emotionalProfileId",
			"type",
			"latest",
		])
		.index("by_sessionId", ["sessionId"])
		.index("by_lastSightedIn", ["lastSightedIn"])
		.index("by_chainId", ["chainId"])
		.index("by_emotionalProfileId_and_usedAt", [
			"emotionalProfileId",
			"usedAt",
		]),

	memory_outcome_events: defineTable({
		answer: creditedAnswerValidator,
		cardId: v.id("follow_up_cards"),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		importance: v.number(),
		itemId: v.id("memory_items"),
		replaced: v.optional(
			v.object({
				itemId: v.id("memory_items"),
				startedCardId: v.optional(v.id("follow_up_cards")),
			})
		),
		sessionId: v.id("sessions"),
		startedCardId: v.optional(v.id("follow_up_cards")),
		weightBefore: v.optional(v.number()),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_cardId", ["cardId"])
		.index("by_sessionId", ["sessionId"])
		.index("by_itemId", ["itemId"]),

	memory_profile_queue: defineTable({
		backfill: v.optional(v.boolean()),
		emotionalProfileId: v.id("emotional_profiles"),
		queuedAt: v.number(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_queuedAt", ["queuedAt"]),

	memory_profiles: defineTable({
		calibration: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		lines: v.array(profileLineValidator),
		readAt: v.optional(v.number()),
		semanticCut: v.optional(v.boolean()),
		updatedAt: v.number(),
		version: v.number(),
		writerVersion: v.string(),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	monthly_event_states: defineTable({
		carryUntil: v.optional(v.number()),
		choice: v.union(
			v.literal("read"),
			v.literal("passed"),
			v.literal("written")
		),
		chosenAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		eventId: v.id("monthlyEvents"),
	})
		.index("by_emotionalProfileId_and_eventId", [
			"emotionalProfileId",
			"eventId",
		])
		.index("by_emotionalProfileId_and_carryUntil", [
			"emotionalProfileId",
			"carryUntil",
		]),

	monthlyEvents: defineTable({
		body: v.string(),

		ctaLabel: v.optional(v.string()),
		ctaRoute: v.optional(v.string()),

		editedBy: v.optional(v.string()),
		endDate: v.string(),

		imageStorageId: v.optional(v.id("_storage")),

		imageUrl: v.optional(v.string()),

		linkUrl: v.optional(v.string()),

		priority: v.number(),

		sessionPrompt: v.optional(v.string()),
		slug: v.string(),

		startDate: v.string(),

		title: v.string(),
		updatedAt: v.optional(v.number()),
	})
		.index("by_slug", ["slug"])
		.index("by_priority", ["priority", "startDate"])
		.index("by_endDate", ["endDate"]),

	notification_log: defineTable({
		content: v.string(),
		createdAt: v.number(),

		delivered: v.boolean(),
		emotionalProfileId: v.id("emotional_profiles"),

		generatedBy: v.optional(
			v.union(
				v.literal("haiku_personalized"),
				v.literal("template_cold_start"),
				v.literal("template_fallback")
			)
		),

		landed: v.optional(
			v.union(
				v.literal("felt_right"),
				v.literal("too_much"),
				v.literal("not_enough")
			)
		),

		outreachId: v.optional(v.id("outreach")),

		patternContextUsed: v.optional(v.boolean()),

		reachUsed: v.optional(
			v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
		),

		resultedInSession: v.optional(v.boolean()),

		scheduledFor: v.number(),
		sentAt: v.optional(v.number()),

		suppressedReason: v.optional(
			v.union(
				v.literal("rate_limit"),
				v.literal("user_inactive"),
				v.literal("escalation_active")
			)
		),

		triggerReason: v.string(),

		type: v.union(
			v.literal("gentle_return"),
			v.literal("pattern_nudge"),
			v.literal("milestone"),
			v.literal("affirmation"),
			v.literal("follow_up"),
			v.literal("kindling_ready"),
			v.literal("streak_milestone"),
			v.literal("domain_unlock"),
			v.literal("achievement"),
			v.literal("daily_quote")
		),
	})
		.index("by_profile", ["emotionalProfileId", "sentAt"])

		.index("by_type", ["type", "resultedInSession"])

		.index("by_schedule", ["delivered", "scheduledFor"])

		.index("by_profile_and_reach", ["emotionalProfileId", "reachUsed"]),

	outreach: defineTable({
		answeredAt: v.optional(v.number()),
		content: outreachContentValidator,
		createdAt: v.number(),
		dedupeKey: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		followUpId: v.optional(v.id("follow_up_cards")),
		intent: outreachIntentValidator,
		moment: v.optional(outreachMomentValidator),
		outcome: outreachOutcomeValidator,
		provenance: outreachProvenanceValidator,
		resultedInSession: v.optional(v.boolean()),
		sendAt: v.optional(v.number()),
		suppressedReason: v.optional(suppressedReasonValidator),
		tier: v.optional(followUpTierValidator),
		variants: v.optional(outreachVariantsValidator),
	})
		.index("by_dedupe", ["dedupeKey"])
		.index("by_profile_created", ["emotionalProfileId", "createdAt"])
		.index("by_follow_up", ["followUpId"]),

	outreach_channels: defineTable({
		channel: outreachChannelValidator,
		enabled: v.boolean(),
		plan: channelPlanValidator,
		updatedAt: v.number(),
		updatedBy: v.optional(v.string()),
	}).index("by_channel", ["channel"]),

	outreach_deliveries: defineTable({
		attempts: v.number(),
		channel: outreachChannelValidator,
		checkInOpen: v.optional(v.literal(true)),
		collapsedAt: v.optional(v.number()),
		createdAt: v.number(),
		error: v.optional(
			v.object({
				code: v.optional(v.string()),
				kind: channelErrorKindValidator,
			})
		),
		finishedAt: v.optional(v.number()),
		isFallback: v.boolean(),
		notificationLogId: v.optional(v.id("notification_log")),
		outreachId: v.id("outreach"),
		providerChatId: v.optional(v.string()),
		providerMessageId: v.optional(v.string()),
		resendEmailId: v.optional(v.string()),
		revealedAt: v.optional(v.number()),
		sentAt: v.optional(v.number()),
		status: deliveryStatusValidator,
		workId: v.optional(v.string()),
	})
		.index("by_outreach", ["outreachId"])
		.index("by_channel_provider_message", ["channel", "providerMessageId"])
		// Resend's id for an email, for an event that arrives after the
		// component's daily cleanup deleted its copy.
		.index("by_channel_resend_email", ["channel", "resendEmailId"])
		.index("by_chat_check_in", ["providerChatId", "checkInOpen"]),

	path_steps: defineTable({
		actionType: v.string(),
		looseMatch: v.optional(v.boolean()),
		looseScore: v.optional(v.number()),
		order: v.number(),
		params: v.any(),
		pathId: v.id("paths"),
		pieceId: v.optional(v.id("pieces")),
		state: v.union(
			v.literal("pending"),
			v.literal("done"),
			v.literal("skipped")
		),
		why: v.string(),
		why_: v.optional(v.string()),
	}).index("by_path", ["pathId"]),

	paths: defineTable({
		completionTokens: v.optional(v.number()),
		emotionalProfileId: v.id("emotional_profiles"),
		emotionalProfileVersionId: v.optional(v.id("semantic_profiles")),
		generatedAt: v.number(),
		model: v.string(),
		modelVersion: v.string(),
		promptTokens: v.optional(v.number()),
		sessionId: v.id("sessions"),
		status: v.union(
			v.literal("active"),
			v.literal("replaced"),
			v.literal("dismissed"),
			v.literal("completed")
		),
	})
		.index("by_profile_and_status", ["emotionalProfileId", "status"])
		.index("by_session", ["sessionId"])
		.index("by_emotionalProfileId_and_generatedAt", [
			"emotionalProfileId",
			"generatedAt",
		]),

	piece_failure_days: defineTable({
		count: v.number(),
		day: v.string(),
		kind: pieceFailureValidator,
	}).index("by_day_and_kind", ["day", "kind"]),

	piece_months: defineTable({
		month: v.string(),
		seconds: v.number(),
	}).index("by_month", ["month"]),

	piece_refusal_days: defineTable({
		count: v.number(),
		day: v.string(),
		kind: pieceRefusalKindValidator,
	}).index("by_day_and_kind", ["day", "kind"]),

	piece_removals: defineTable({
		count: v.number(),
		day: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	piece_settings: defineTable(
		v.union(
			v.object({
				key: v.literal("make"),
				on: v.boolean(),
				updatedAt: v.number(),
				updatedBy: v.string(),
			}),
			v.object({
				key: v.literal("ceiling"),
				minutes: v.number(),
				updatedAt: v.number(),
				updatedBy: v.string(),
			})
		)
	).index("by_key", ["key"]),

	piece_usage_days: defineTable({
		credits: v.number(),
		day: v.string(),
		madeMs: v.number(),
		pieces: v.number(),
		requestedSeconds: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	}).index("by_day_and_tier", ["day", "tier"]),

	pieces: defineTable({
		audioKey: v.optional(v.string()),
		c2pa: v.optional(v.boolean()),
		compositionPlan: v.optional(v.string()),
		description: v.string(),
		durationMs: v.optional(v.number()),
		emotionalProfileId: v.id("emotional_profiles"),
		failedAt: v.optional(v.number()),
		failure: v.optional(pieceFailureValidator),
		generatedAt: v.optional(v.number()),
		holdId: v.optional(v.id("credit_holds")),
		instrumental: v.boolean(),
		lengthS: v.number(),
		lyrics: v.optional(v.string()),
		madeFrom: v.optional(v.id("pieces")),
		makingAt: v.optional(v.number()),
		modelId: v.string(),
		origin: pieceOriginValidator,
		peaks: v.optional(v.array(v.number())),
		playedAt: v.optional(v.number()),
		price: v.number(),
		providerRequestId: v.optional(v.string()),
		readyAt: v.optional(v.number()),
		refusal: v.optional(pieceRefusalValidator),
		refusedAt: v.optional(v.number()),
		renamedTitle: v.optional(v.string()),
		requestedAt: v.number(),
		requestId: v.string(),
		sections: v.optional(pieceSectionsValidator),
		seenAt: v.optional(v.number()),
		sha256: v.optional(v.string()),
		songMetadata: v.optional(songMetadataValidator),
		state: v.union(
			v.literal("waiting"),
			v.literal("making"),
			v.literal("ready"),
			v.literal("failed"),
			v.literal("refused")
		),
		title: v.optional(v.string()),
		twigId: v.optional(v.id("path_steps")),
		wordTimestamps: v.optional(v.array(wordTimestampValidator)),
	})
		.index("by_emotionalProfileId_and_requestedAt", [
			"emotionalProfileId",
			"requestedAt",
		])
		.index("by_emotionalProfileId_and_state", ["emotionalProfileId", "state"])
		.index("by_emotionalProfileId_and_requestId", [
			"emotionalProfileId",
			"requestId",
		])
		.index("by_state_and_makingAt", ["state", "makingAt"])
		.index("by_state_and_requestedAt", ["state", "requestedAt"]),

	preferences: defineTable({
		avatarId: v.optional(v.string()),

		colorTheme: v.optional(v.string()),

		contributeByDefault: v.boolean(),

		country: v.optional(v.string()),

		dataRetentionPreference: dataRetentionPreferenceValidator,

		displayName: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),

		exploreHiddenContinue: v.optional(v.array(exploreHiddenContinueValidator)),
		exploreUsesSessions: v.optional(v.boolean()),

		hiddenProfileCards: v.optional(v.array(profileCardValidator)),

		libraryAudiences: v.optional(v.array(v.string())),

		mirrorTone: v.union(
			v.literal("poetic"),
			v.literal("gentle"),
			v.literal("direct"),
			v.literal("adaptive"),
			v.literal("witnessed")
		),

		motionPreference: v.optional(motionPreferenceValidator),

		notifications: v.object({
			achievement: v.optional(v.boolean()),
			channelOrder: v.optional(v.array(outreachChannelValidator)),
			chat: v.optional(v.boolean()),
			dailyQuote: v.optional(dailyQuoteSettingValidator),
			enabled: v.boolean(),
			gentleReturn: v.boolean(),
			gifts: v.optional(v.boolean()),
			letters: v.optional(v.boolean()),
			milestone: v.boolean(),
			patternNudge: v.boolean(),
			pieces: v.optional(v.boolean()),
			quietWindow: v.optional(
				v.object({
					dontReachAfter: v.number(),
					dontReachBefore: v.number(),
				})
			),
			reach: v.optional(
				v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
			),
			// Streak milestones (#439). DEPRECATED(remove-after: data): no longer
			// read; badge pushes replaced the streak-milestone push (#700), and
			// `achievement` governs those. See DEPRECATIONS.md.
			streakMilestone: v.optional(v.boolean()),
			timezone: v.optional(v.string()),
		}),

		personalMemoryEnabled: v.optional(v.boolean()),
		personalMemoryGeneration: v.optional(v.number()),
		personalMemoryResumedAt: v.optional(v.number()),

		preferredInputType: v.union(v.literal("text"), v.literal("voice")),

		preferredName: v.optional(v.string()),

		quoteBackground: v.optional(quoteBackgroundValidator),

		quotes: v.optional(
			v.object({
				// Whether the user opted into the old on-device daily quote
				// reminders. DEPRECATED(remove-after: app >= the first build that
				// adopts them into `notifications.dailyQuote`, B19): read once, by
				// `dailyQuotes/pushSettings.adoptLegacyReminders`. See DEPRECATIONS.md.
				notificationEnabled: v.boolean(),
				notificationTime: v.optional(v.string()),
				shownQuoteIds: v.array(v.id("quotes")),
				themes: v.array(v.string()),
			})
		),
		// DEPRECATED(remove-after: app >= min-supported-version-that-writes
		// motionPreference): back-compat boolean mirror of motionPreference. Old
		// shipped UIs still read/write this, so the mutation keeps the two fields in
		// sync. Resolver precedence: motionPreference ?? (reducedMotion ? "reduced"
		// : "system"). Delete once no store-published client references it.
		reducedMotion: v.boolean(),

		registerComplaint: v.optional(v.boolean()),

		spaceName: v.optional(v.string()),

		spaceNamePromptDismissed: v.optional(v.boolean()),
		talkDirectness: v.optional(talkDirectnessValidator),
		talkLook: v.optional(talkLookValidator),
		talkNameAsked: v.optional(v.boolean()),
		talkPace: v.optional(talkPaceValidator),
		talkView: v.optional(talkViewValidator),
		talkVoice: v.optional(voiceSlugValidator),

		theme: v.union(v.literal("light"), v.literal("dark"), v.literal("system")),

		voice: v.optional(voiceSlugValidator),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_retention", ["dataRetentionPreference"]),

	product_feedback: defineTable({
		context: v.object({
			appVersion: v.string(),
			buildNumber: v.optional(v.string()),
			channel: v.optional(v.string()),
			platform: v.string(),
			route: v.string(),
			themeName: v.string(),
			updateId: v.optional(v.string()),
		}),
		conversationId: v.optional(v.id("xolacer_conversations")),
		createdAt: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		kind: v.union(
			v.literal("bug"),
			v.literal("idea"),
			v.literal("concern"),
			v.literal("flag"),
			v.literal("general")
		),
		mayContact: v.optional(v.boolean()),
		messageId: v.optional(v.string()),
		reopenedAt: v.optional(v.number()),
		reopenedBy: v.optional(v.string()),
		resolvedAt: v.optional(v.number()),
		resolvedBy: v.optional(v.string()),
		status: v.optional(v.union(v.literal("new"), v.literal("resolved"))),
		subjectProfileId: v.optional(v.id("emotional_profiles")),
		text: v.string(),
	})
		.index("by_profile_and_created", ["emotionalProfileId", "createdAt"])
		.index("by_status_and_created", ["status", "createdAt"])
		.index("by_kind_and_status_and_created", ["kind", "status", "createdAt"]),

	// The push component stores exactly one token per recipient key.
	push_devices: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		expoPushToken: v.string(),
		historyWatch: v.optional(
			v.object({ fingerprint: v.string(), since: v.number() })
		),
		lastRegisteredAt: v.number(),
		retiringSince: v.optional(v.number()),
	})
		.index("by_profile_live", [
			"emotionalProfileId",
			"retiringSince",
			"lastRegisteredAt",
		])
		.index("by_token", ["expoPushToken"]),

	quote_backgrounds: defineTable({
		active: v.boolean(),
		audio: v.optional(quoteBackgroundFileValidator),
		ink: quoteBackgroundInkValidator,
		key: v.string(),
		kind: quoteBackgroundKindValidator,
		name: v.string(),
		order: v.number(),
		plus: v.boolean(),
		poster: v.optional(quoteBackgroundFileValidator),
		updatedAt: v.number(),
		video: v.optional(quoteBackgroundFileValidator),
	})
		.index("by_key", ["key"])
		.index("by_active_and_order", ["active", "order"]),

	quote_themes: defineTable({
		quoteId: v.id("quotes"),
		theme: v.string(),
	})
		.index("by_theme", ["theme"])
		.index("by_quoteId", ["quoteId"]),

	quotes: defineTable({
		language: v.optional(v.string()),
		source: v.optional(v.string()),
		text: v.string(),
		themes: v.array(v.string()),
		title: v.optional(v.string()),
	})
		.index("by_theme_0", ["themes"])
		.searchIndex("search_text", { searchField: "text" }),

	reflection_author_claims: defineTable({
		authorTag: v.string(),
		displayText: v.string(),
	}).index("by_displayText_and_authorTag", ["displayText", "authorTag"]),

	// Required by App Store Guideline 1.2 (UGC moderation mechanism).
	reflection_reports: defineTable({
		createdAt: v.number(),
		reason: v.union(
			v.literal("offensive"),
			v.literal("self_harm"),
			v.literal("spam"),
			v.literal("other")
		),
		reflectionId: v.id("reflections"),
		reporterProfileId: v.id("emotional_profiles"),
	})
		.index("by_reflection", ["reflectionId"])
		.index("by_profile_reflection", ["reporterProfileId", "reflectionId"]),

	reflection_resonances: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		reflectionId: v.id("reflections"),
	})
		.index("by_profile_reflection", ["emotionalProfileId", "reflectionId"])
		.index("by_reflection", ["reflectionId"]),

	reflections: defineTable({
		addedAt: v.number(),
		authorTag: v.optional(v.string()),
		displayText: v.string(),

		granularLabel: v.optional(v.string()),

		intensity: v.number(),

		isSeed: v.boolean(),

		primaryEmotion: v.string(),

		resonanceCount: v.number(),

		status: v.union(
			v.literal("active"),
			v.literal("flagged"),
			v.literal("removed")
		),

		thematicTags: v.array(v.string()),
	})
		.index("by_emotion", ["primaryEmotion", "status"])

		.index("by_granular", ["granularLabel", "status"])

		.index("by_resonance", ["status", "resonanceCount"])

		.index("by_status", ["status", "addedAt"])

		.index("by_seed_displayText", ["isSeed", "displayText"]),

	search_index_jobs: defineTable({
		index: v.union(v.literal("exercises"), v.literal("xolacers")),
		jobId: v.id("_scheduled_functions"),
		startedBy: v.string(),
		startedByName: v.string(),
	}).index("by_index", ["index"]),

	semantic_profiles: defineTable({
		calibration: v.optional(v.string()),

		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		emotionalSignatures: v.optional(v.string()),

		recurringThemes: v.optional(v.string()),
		trajectory: v.optional(v.string()),

		updatedAt: v.optional(v.number()),

		version: v.number(),

		writerVersion: v.string(),
	}).index("by_profile_version", ["emotionalProfileId", "version"]),

	session_turns: defineTable({
		createdAt: v.number(),

		modelVersion: v.string(),

		revisedMirrorText: v.string(),
		sessionId: v.id("sessions"),

		turnNumber: v.number(),

		userFeedback: v.union(v.literal("not_quite"), v.literal("say_more")),

		userInput: v.optional(v.string()),
	}).index("by_session", ["sessionId", "turnNumber"]),

	sessions: defineTable({
		askPersonName: v.optional(v.boolean()),
		companionName: v.optional(v.string()),
		completedAt: v.optional(v.number()),

		confirmationState: v.optional(
			v.union(
				v.literal("confirmed"),
				v.literal("refined"),
				v.literal("gave_up"),
				v.literal("abandoned")
			)
		),

		contributedReflection: v.optional(v.boolean()),

		createdAt: v.number(),

		customPrompt: v.optional(v.string()),

		dayOfWeek: v.optional(v.number()),

		distilledText: v.optional(v.string()),

		domainUnlock: v.optional(
			v.object({
				domains: v.array(domainValidator),
				first: v.boolean(),
				seenAt: v.optional(v.number()),
			})
		),
		elevenLabsConversationId: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),

		entryType: v.union(
			v.literal("open_prompt"),
			v.literal("guided_entry"),
			v.literal("body_scan"),
			v.literal("word_cloud"),
			v.literal("voice"),
			v.literal("talk")
		),
		errorCode: v.optional(sessionErrorCodeValidator),

		errorMessage: v.optional(v.string()),

		escalationResources: v.optional(v.array(resourceValidator)),

		escalationTriggered: v.optional(v.boolean()),

		exerciseId: v.optional(v.id("exercises")),

		exerciseSimilarity: v.optional(v.record(v.string(), v.number())),

		exerciseSlots: v.optional(v.record(v.string(), v.string())),
		followUpDecidedBy: v.optional(followUpDecisionSourceValidator),

		followUpWorkflowId: v.optional(vWorkflowId),

		freezeDuration: v.optional(v.number()),

		freezeOccurred: v.optional(v.boolean()),

		fromEntryId: v.optional(v.id("library_entries")),

		gapNamed: v.optional(v.boolean()),

		inputDuration: v.optional(v.number()),

		kept: v.optional(v.boolean()),

		kindlingSettingUpAt: v.optional(v.number()),

		matchedExerciseId: v.optional(v.id("exercises")),

		mirrorAudioStorageId: v.optional(v.id("_storage")),

		mirrorModelVersion: v.optional(v.string()),

		mirrorText: v.optional(v.string()),
		moodPosition: v.optional(v.number()),

		pathChosen: v.optional(
			v.union(v.literal("solo"), v.literal("peers"), v.literal("exit"))
		),

		pathCompleted: v.optional(v.boolean()),
		personName: v.optional(v.string()),

		postSessionMood: v.optional(
			v.union(
				v.literal("lighter"),
				v.literal("same"),
				v.literal("heavier"),
				v.literal("unsure")
			)
		),

		processingStage: v.optional(
			v.union(v.literal("writing"), v.literal("connecting"))
		),
		providerDeletedAt: v.optional(v.number()),

		rawInput: v.optional(v.string()),

		rawInputLength: v.optional(v.number()),

		requiresFollowUp: v.optional(v.boolean()),

		safeguardLevel: v.optional(
			v.union(
				v.literal("none"),
				v.literal("gentle"),
				v.literal("elevated"),
				v.literal("crisis")
			)
		),

		semanticMatchIds: v.optional(v.array(v.id("reflections"))),

		sessionDuration: v.optional(v.number()),

		sessionMode: v.optional(v.union(v.literal("day"), v.literal("night"))),

		state: v.union(
			v.literal("initiated"),
			v.literal("input_received"),
			v.literal("processing"),
			v.literal("mirror_delivered"),
			v.literal("confirmed"),
			v.literal("path_selected"),
			v.literal("path_in_progress"),
			v.literal("completed"),
			v.literal("abandoned"),
			v.literal("error")
		),

		swappedExerciseIds: v.optional(v.array(v.id("exercises"))),
		talkCheckIn: v.optional(
			v.object({ cardId: v.id("follow_up_cards"), text: v.string() })
		),
		talkCompanionVersion: v.optional(v.string()),
		talkCrisisLineSpoken: v.optional(v.boolean()),
		talkDirectness: v.optional(talkDirectnessValidator),
		talkFlaggedAt: v.optional(v.number()),
		talkFlags: v.optional(v.array(talkIssueValidator)),
		talkFromSeq: v.optional(v.number()),

		talkKey: v.optional(v.string()),
		talkMemory: v.optional(v.string()),
		talkMemoryGeneration: v.optional(v.number()),
		talkMirrorLater: v.optional(v.boolean()),
		talkMirrorRetries: v.optional(v.number()),
		talkRecall: v.optional(
			v.object({ lines: v.array(v.string()), surfaced: v.array(v.string()) })
		),
		talkSafety: v.optional(talkPeakValidator),
		talkSlowed: v.optional(v.boolean()),

		textures: v.optional(v.array(v.string())),

		timeOfDay: v.optional(
			v.union(
				v.literal("early_morning"),
				v.literal("morning"),
				v.literal("afternoon"),
				v.literal("evening"),
				v.literal("late_night")
			)
		),

		toneUsed: v.optional(
			v.union(
				v.literal("poetic"),
				v.literal("gentle"),
				v.literal("direct"),
				v.literal("adaptive"),
				v.literal("witnessed")
			)
		),
		updatedAt: v.number(),
	})
		.index("by_profile_time", ["emotionalProfileId", "createdAt"])
		.index("by_emotionalProfileId_and_updatedAt", [
			"emotionalProfileId",
			"updatedAt",
		])

		.index("by_profile_state", ["emotionalProfileId", "state"])

		.index("by_escalation", ["escalationTriggered", "createdAt"])

		.index("by_date", ["createdAt"])

		.index("by_state_and_updatedAt", ["state", "updatedAt"])

		.index("by_model_version", ["mirrorModelVersion", "confirmationState"])

		.index("by_profile_gapNamed", [
			"emotionalProfileId",
			"gapNamed",
			"createdAt",
		])

		.index("by_entryType_and_state_and_rawInputLength", [
			"entryType",
			"state",
			"rawInputLength",
		])

		.index("by_providerDeletedAt_and_elevenLabsConversationId", [
			"providerDeletedAt",
			"elevenLabsConversationId",
		])

		.index("by_talkFlaggedAt", ["talkFlaggedAt"])

		.index("by_emotionalProfileId_and_kindlingSettingUpAt", [
			"emotionalProfileId",
			"kindlingSettingUpAt",
		]),

	signature_insights: defineTable({
		citedSessionIds: v.array(v.id("sessions")),
		emotionalProfileId: v.id("emotional_profiles"),
		runAt: v.number(),
		text: v.string(),
		writtenAt: v.number(),
	}).index("by_emotionalProfileId_and_runAt", ["emotionalProfileId", "runAt"]),

	spark_spends: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		item: v.literal("streak_freeze"),
		sparks: v.number(),
		spentAt: v.number(),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	steadiness_insights: defineTable({
		citedSessionIds: v.array(v.id("sessions")),
		direction: v.optional(
			v.union(v.literal("lower"), v.literal("higher"), v.literal("none"))
		),
		domains: v.array(domainValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		kind: v.union(
			v.literal("thread"),
			v.literal("crowding"),
			v.literal("say_vs_after"),
			v.literal("relief"),
			v.literal("absence"),
			// DEPRECATED(remove-after: no steadiness_insights row has these kinds): #525's
			// first build; never shown (insightsFor drops them), replaced by each profile's next run.
			v.literal("link"),
			v.literal("helped"),
			v.literal("then_now"),
			v.literal("shape")
		),
		oldestCitedAt: v.number(),
		runAt: v.number(),
		scoresAt: v.optional(v.array(v.number())),
		text: v.string(),
		writtenAt: v.number(),
	}).index("by_emotionalProfileId_and_oldestCitedAt", [
		"emotionalProfileId",
		"oldestCitedAt",
	]),

	// One row per Stream event we have already counted, keyed by the stable
	// `X-Webhook-Id` header Stream reuses across retries of the same event.
	stream_webhook_events: defineTable({
		webhookId: v.string(),
	}).index("by_webhookId", ["webhookId"]),

	talk_charges: defineTable({
		chargeId: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		endedAt: v.optional(v.number()),
		purchasedChargeId: v.optional(v.string()),
		purchasedReserved: v.optional(v.number()),
		reserved: v.number(),
		sessionId: v.id("sessions"),
		startedAt: v.number(),
		talkKey: v.optional(v.string()),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_sessionId", ["sessionId"])
		.index("by_startedAt", ["startedAt"]),

	talk_conversations: defineTable({
		conversationId: v.string(),
		providerDeletedAt: v.optional(v.number()),
		sessionId: v.id("sessions"),
		talkKey: v.string(),
	})
		.index("by_sessionId", ["sessionId"])
		.index("by_providerDeletedAt_and_conversationId", [
			"providerDeletedAt",
			"conversationId",
		]),

	talk_demos: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		endedBy: v.optional(v.union(v.literal("reply"), v.literal("safety"))),
		openedAt: v.number(),
		spokeAt: v.optional(v.number()),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	talk_turns: defineTable({
		// The companion's reply as we served it, until ElevenLabs' next resend
		// of the history (what was actually spoken) replaces it.
		provisional: v.optional(v.boolean()),
		role: v.union(v.literal("person"), v.literal("companion")),
		seq: v.number(),
		sessionId: v.id("sessions"),
		text: v.string(),
	}).index("by_session_and_seq", ["sessionId", "seq"]),

	talk_usage_months: defineTable({
		month: v.string(),
		seconds: v.number(),
		shard: v.number(),
		talks: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
		unchargedTalks: v.number(),
		unreportedTalks: v.optional(v.number()),
	}).index("by_month_and_tier_and_shard", ["month", "tier", "shard"]),

	telegram_bot: defineTable({
		configuredAt: v.number(),
		lastPendingUpdateCount: v.optional(v.number()),
		secretHash: v.string(),
		username: v.string(),
	}),

	topics: defineTable({
		editedBy: v.optional(v.string()),
		slug: v.string(),
		thumbhash: v.optional(v.string()),
		thumbKey: v.string(),
		thumbSha256: v.string(),
		title: v.optional(v.string()),
		updatedAt: v.optional(v.number()),
	})
		.index("by_slug", ["slug"])
		.index("by_thumbKey", ["thumbKey"]),

	user_achievements: defineTable({
		achievementId: v.string(),
		earnedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		milestone: v.optional(milestoneDetailValidator),
		pinnedAt: v.optional(v.number()),
		pushedAt: v.optional(v.number()),
		seenAt: v.optional(v.number()),
		source: v.union(v.literal("live"), v.literal("backfill")),
		sparks: v.number(),
	})
		.index("by_emotionalProfileId_and_achievementId", [
			"emotionalProfileId",
			"achievementId",
		])
		.index("by_emotionalProfileId_and_earnedAt", [
			"emotionalProfileId",
			"earnedAt",
		])
		.index("by_emotionalProfileId_and_source_and_seenAt_and_pushedAt", [
			"emotionalProfileId",
			"source",
			"seenAt",
			"pushedAt",
		]),
	users: defineTable({
		accountStatus: v.union(
			v.literal("active"),
			v.literal("suspended"),
			v.literal("deleted"),
			v.literal("purging")
		),
		authProvider: v.union(
			v.literal("apple"),
			v.literal("google"),
			v.literal("email")
		),

		authProviderAccountId: v.string(),

		createdAt: v.number(),

		deletionRequestedAt: v.optional(v.number()),

		emotionalProfileId: v.id("emotional_profiles"),

		isXolacer: v.optional(v.boolean()),

		tokenIdentifier: v.string(),
		updatedAt: v.number(),
	})
		.index("by_auth_provider", ["authProvider", "authProviderAccountId"])

		.index("by_token", ["tokenIdentifier"])

		.index("by_deletion", ["accountStatus", "deletionRequestedAt"])

		.index("by_emotional_profile", ["emotionalProfileId"]),

	xolace_channel_cache: defineTable({
		lastNotifiedAt: v.optional(v.number()),
		senderId: v.string(),
		sentAt: v.number(),
		text: v.string(),
	}),

	xolacer_conversations: defineTable({
		acceptedAt: v.optional(v.number()),

		archivedByUserAt: v.optional(v.number()),
		archivedByXolacerAt: v.optional(v.number()),

		camperTag: v.optional(v.string()),
		closedReason: v.optional(
			v.union(
				v.literal("declined"),
				v.literal("expired"),
				v.literal("blocked"),
				v.literal("xolacer_left")
			)
		),
		declinedAt: v.optional(v.number()),

		deletedByUser: v.optional(v.boolean()),
		deletedByXolacer: v.optional(v.boolean()),
		lastMessageAt: v.optional(v.number()),
		// DEPRECATED(remove-after: no live rows carry it): the row-wide stamp the
		// two fields above replaced. Nothing reads or writes it; kept only so rows
		// written before the split still validate. A stale value is harmless — the
		// window it described was two minutes long.
		lastMessageNotifiedAt: v.optional(v.number()),
		lastNotifiedUserAt: v.optional(v.number()),
		lastNotifiedXolacerAt: v.optional(v.number()),
		messageCount: v.optional(v.number()),

		origin: v.optional(v.union(v.literal("suggestion"), v.literal("direct"))),

		requestedAt: v.number(),

		restingReason: v.optional(v.union(v.literal("manual"), v.literal("quiet"))),

		status: v.union(
			v.literal("requested"),
			v.literal("open"),
			v.literal("resting"),
			v.literal("closed")
		),

		streamChannelId: v.optional(v.string()),
		userProfileId: v.id("emotional_profiles"),
		xolacerProfileId: v.id("emotional_profiles"),
	})
		.index("by_user_and_status", ["userProfileId", "status"])
		.index("by_xolacer_and_status", ["xolacerProfileId", "status"])
		.index("by_user_and_xolacer", ["userProfileId", "xolacerProfileId"])
		.index("by_status_and_lastMessageAt", ["status", "lastMessageAt"]),

	xolacer_profiles: defineTable({
		active: v.boolean(),
		bio: v.optional(v.string()),

		complete: v.boolean(),

		createdAt: v.number(),

		displayName: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		photoUrl: v.optional(v.string()),
		ratingCount: v.optional(v.number()),

		// Convex has no count operator.
		ratingSum: v.optional(v.number()),
		specialties: v.optional(v.array(specialtyValidator)),
		updatedAt: v.number(),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_complete_and_active", ["complete", "active"]),
});
