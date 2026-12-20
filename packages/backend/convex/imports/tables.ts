import { vWorkflowId } from "@convex-dev/workflow";
import { defineTable } from "convex/server";
import { v } from "convex/values";

export const importsTables = {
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
};
