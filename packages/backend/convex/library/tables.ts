import { defineTable } from "convex/server";
import { v } from "convex/values";

export const libraryTables = {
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
};
