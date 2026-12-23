import { vWorkflowId } from "@convex-dev/workflow";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { eventAskedValidator } from "../followUps/anchors";
import { specialtyValidator } from "../lib/specialties";
import {
	followUpReasonCodeValidator,
	safeguardLevelValidator,
	supportNeedValidator,
	triggerTypeValidator,
} from "../lib/validators";
import { memoryCostFeatureValidator } from "./costPrices";
import {
	memoryItemEventValidator,
	memoryItemMomentValidator,
	memoryItemOriginValidator,
	memoryItemSourceValidator,
	memoryItemStatusValidator,
	memoryItemToolValidator,
	memoryItemTypeValidator,
} from "./itemValidators";
import { profileLineValidator } from "./profileValidators";
import { creditedAnswerValidator } from "./toolOutcomes";

export const memoryTables = {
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
		.index("by_emotionalProfileId_and_safeguardLevel_and_createdAt", [
			"emotionalProfileId",
			"safeguardLevel",
			"createdAt",
		])

		.index("by_classifier_version", ["classifierVersion"])

		.index("by_risk", ["riskFlag", "createdAt"])

		.index("by_session", ["sessionId"])

		.index("by_createdAt", ["createdAt"]),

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
		// The answer given before it on its day (#1249), for Talk and reflect that day.
		askedBefore: v.optional(eventAskedValidator),
		chainId: v.optional(v.id("memory_items")),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		event: v.optional(memoryItemEventValidator),
		expiresAt: v.optional(v.number()),
		forgetId: v.optional(v.id("memory_forgets")),
		/** A kit's tool (#1189), set only by `addKitTool`; own items leave it unset (`memory/kitTools.ts`). */
		fromKit: v.optional(v.literal(true)),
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
		// Own items: `fromKit` undefined (`memory/kitTools.ts`).
		.index("by_emotionalProfileId_and_fromKit_and_latest", [
			"emotionalProfileId",
			"fromKit",
			"latest",
		])
		.index("by_emotionalProfileId_and_fromKit_and_type_and_latest", [
			"emotionalProfileId",
			"fromKit",
			"type",
			"latest",
		])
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
		// Absent when the card was opened without a session.
		sessionId: v.optional(v.id("sessions")),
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

	signature_insights: defineTable({
		citedSessionIds: v.array(v.id("sessions")),
		emotionalProfileId: v.id("emotional_profiles"),
		runAt: v.number(),
		text: v.string(),
		writtenAt: v.number(),
	}).index("by_emotionalProfileId_and_runAt", ["emotionalProfileId", "runAt"]),
};
