import { vWorkflowId } from "@convex-dev/workflow";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	domainValidator,
	followUpDecisionSourceValidator,
	resourceValidator,
	sessionErrorCodeValidator,
	talkIssueValidator,
	talkPeakValidator,
} from "../lib/validators";
import { talkDirectnessValidator } from "../lib/voices";
import { openingValidator } from "./opening";

export const sessionsTables = {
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
		/** When they saw the question this session offered to keep, so it is counted once. */
		comeBackOfferedAt: v.optional(v.number()),
		/** The question the end of this session offers to keep (`keptQuestions/offer.ts`). */
		comeBackQuestionId: v.optional(v.id("opening_questions")),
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

		/**
		 * When a new reading ("Not quite", "Say more") last took this session's
		 * `safeguardLevel` from flagged to none. The level keeps only the newest
		 * reading and a gentle flag has no escalation event, so this is all that
		 * says there was one (`paths.ts` `sessionFlaggedSince`).
		 */
		flagLoweredAt: v.optional(v.number()),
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
		opening: v.optional(openingValidator),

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

		/** It answered the question they had kept, and took it (`keptQuestions/keep.ts` `spendKept`). */
		spentKeptQuestion: v.optional(v.boolean()),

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
		/**
		 * The one kit tool chain this conversation may name (#1250): the first
		 * its tool block showed. No other kit item shows after it. Kept past
		 * finalize, so a reopened Talk is the same conversation. Held in an
		 * object, as the session cascade walks only top-level ids
		 * (`lib/sessionCascade.test.ts`): a dangling one is read as unheld
		 * (`memory/gate.ts` `kitLockHeld`). `generation` (the memory generation)
		 * and `at`: when it was last stamped, so memory off's sweep
		 * (`memory/purge.ts` `clearTalkKits`) leaves one stamped after memory
		 * came back on; older locks have neither.
		 */
		talkKit: v.optional(
			v.object({
				at: v.optional(v.number()),
				generation: v.optional(v.number()),
				toolId: v.id("memory_items"),
			})
		),
		talkMemory: v.optional(v.string()),
		talkMemoryGeneration: v.optional(v.number()),
		talkMirrorLater: v.optional(v.boolean()),
		talkMirrorRetries: v.optional(v.number()),
		talkRecall: v.optional(
			v.object({
				lines: v.array(v.string()),
				surfaced: v.array(v.string()),
				/**
				 * Talk's tool block (#1250): the tools that best fit what they
				 * just said, their own and kit ones, each as its line.
				 */
				tools: v.optional(
					v.array(
						v.object({
							id: v.id("memory_items"),
							kit: v.optional(v.boolean()),
							line: v.string(),
						})
					)
				),
			})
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
		/**
		 * The classifier couldn't read what they last added ("Say more"), though it was
		 * answered. A later reading takes in every turn, so it clears this.
		 */
		wordsUnread: v.optional(v.boolean()),
	})
		.index("by_profile_time", ["emotionalProfileId", "createdAt"])
		.index("by_emotionalProfileId_and_updatedAt", [
			"emotionalProfileId",
			"updatedAt",
		])

		.index("by_emotionalProfileId_and_safeguardLevel_and_updatedAt", [
			"emotionalProfileId",
			"safeguardLevel",
			"updatedAt",
		])
		.index("by_emotionalProfileId_and_flagLoweredAt", [
			"emotionalProfileId",
			"flagLoweredAt",
		])
		.index("by_profile_and_talkSafety_and_updatedAt", [
			"emotionalProfileId",
			"talkSafety.fromHistory",
			"talkSafety.level",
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
};
