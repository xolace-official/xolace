import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	pieceFailureValidator,
	pieceOriginValidator,
	pieceRefusalKindValidator,
	pieceRefusalValidator,
	pieceSectionsValidator,
	songMetadataValidator,
	wordTimestampValidator,
} from "./validators";

export const piecesTables = {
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
};
