import { vWorkflowId } from "@convex-dev/workflow";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { stressExperimentValidator } from "../kits/validators";
import { domainValidator } from "../lib/validators";
import {
	anchorAnswerValidator,
	anchorKindValidator,
	cardOriginValidator,
	checkInKindValidator,
} from "./anchors";

export const followUpsTables = {
	follow_up_cards: defineTable({
		anchorAnswer: v.optional(anchorAnswerValidator),
		anchorDate: v.optional(v.string()),
		anchorItemId: v.optional(v.id("memory_items")),
		anchorKind: v.optional(anchorKindValidator),
		anchorQuestion: v.optional(v.string()),
		anchorQuestionAfter: v.optional(v.string()),

		cardText: v.string(),

		// Set with `origin` (#1249): which event check-in opened the card.
		checkInKind: v.optional(checkInKindValidator),
		// When an event check-in naming this card was sent (#1249), after the
		// send succeeded. A session's card it reused may still be pending: its
		// push asked them back, so their next return needs no same-sitting gap.
		checkInSentAt: v.optional(v.number()),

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
		// When It got moved closed an event check-in's card (#1249), `expired`
		// and unanswered: no answer is taken on it after, from any surface.
		movedAt: v.optional(v.number()),
		nudgeAt: v.optional(v.number()),
		// Absent on a session's card, and on a crisis in chat's (`chatCrisis.ts`),
		// which has no session but nudges like one. An event check-in's card (#1249) has no
		// session, no workflow and no nudge: its push or message is the invitation.
		origin: v.optional(cardOriginValidator),
		readyAt: v.optional(v.number()),
		resolvedAt: v.optional(v.number()),

		sessionId: v.optional(v.id("sessions")),
		shownAt: v.optional(v.number()),

		status: v.union(
			v.literal("pending"),
			v.literal("ready"),
			v.literal("shown"),
			v.literal("resolved"),
			v.literal("expired"),
			v.literal("superseded")
		),

		// Set on the check-in after an unasked kit offer (#1251), made as the
		// offer is shown. The card has no session and names no item in its text.
		stressExperiment: v.optional(stressExperimentValidator),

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

		// Absent on a card opened with no nudges to send (an event check-in's).
		workflowId: v.optional(vWorkflowId),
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

		.index("by_session", ["sessionId"])

		.index("by_stressExperiment_offeredAt", ["stressExperiment.offeredAt"])

		// A card without a session has no session to be purged with: retention
		// finds it here (`sessionId` undefined).
		.index("by_profile_session_created", [
			"emotionalProfileId",
			"sessionId",
			"createdAt",
		]),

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
};
