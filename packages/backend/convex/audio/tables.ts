import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	explorePhaseValidator,
	licenceValidator,
	trackLoudnessValidator,
	trackPeaksValidator,
	trackSoundValidator,
} from "../lib/validators";

export const audioTables = {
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
};
