import { R2 } from "@convex-dev/r2";
import { ConvexError, type Infer, v } from "convex/values";
import { components, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../../_generated/server";
import { formatOf } from "../../audio/formats";
import { measurePeaksLater } from "../../audio/trackPeaks";
import {
	explorePhaseValidator,
	licenceValidator,
	trackLoudnessValidator,
	trackSoundValidator,
} from "../../lib/validators";
import { trackSearchTextOf } from "../../library/searchText";
import { TOPIC_SLUGS } from "./catalog";
import { indexSignature, trackNamespaces } from "./trackSearch";

export const r2 = new R2(components.r2);

const sharedFields = {
	bestAt: v.optional(v.array(explorePhaseValidator)),
	durationSec: v.number(),
	key: v.string(),
	loudness: v.optional(trackLoudnessValidator),
	newUntil: v.optional(v.number()),
	sha256: v.string(),
	slug: v.string(),
	sourceTags: v.array(v.string()),
	tags: v.array(v.string()),
	thumbhash: v.optional(v.string()),
	thumbKey: v.string(),
	thumbSha256: v.string(),
	title: v.string(),
	topic: v.string(),
};

export const trackUpsertValidator = v.union(
	v.object({
		family: v.literal("support"),
		...sharedFields,
		episodeNumber: v.optional(v.number()),
		narrators: v.optional(v.array(v.string())),
		safetyReviewedAt: v.optional(v.number()),
		series: v.optional(v.string()),
		seriesTitle: v.optional(v.string()),
		tier: v.optional(v.number()),
		transcript: v.optional(v.string()),
	}),
	v.object({
		family: v.literal("music"),
		...sharedFields,
		licence: licenceValidator,
		secondaryTopic: v.optional(v.string()),
		sound: v.optional(trackSoundValidator),
		whatItsFor: v.optional(v.string()),
	})
);

export const mintUploadUrl = internalMutation({
	args: { key: v.string() },
	handler: async (_ctx, { key }) => r2.generateUploadUrl(key),
	returns: v.object({ key: v.string(), url: v.string() }),
});

export const discardUpload = internalMutation({
	args: { audioKey: v.optional(v.string()), thumbKey: v.optional(v.string()) },
	handler: async (ctx, { audioKey, thumbKey }) => {
		if (audioKey) {
			await r2.deleteObject(ctx, audioKey);
		}
		if (thumbKey) {
			const referenced =
				(await ctx.db
					.query("audio_tracks")
					.withIndex("by_thumbKey", (q) => q.eq("thumbKey", thumbKey))
					.first()) ??
				(await ctx.db
					.query("topics")
					.withIndex("by_thumbKey", (q) => q.eq("thumbKey", thumbKey))
					.first());
			if (!referenced) {
				await r2.deleteObject(ctx, thumbKey);
			}
		}
		return null;
	},
	returns: v.null(),
});

export const listTopicThumbKeys = internalQuery({
	args: {},
	handler: async (ctx) => {
		const keys: Record<string, string> = {};
		for await (const row of ctx.db.query("topics")) {
			keys[row.slug] = row.thumbKey;
		}
		return keys;
	},
	returns: v.record(v.string(), v.string()),
});

export async function reindexTrack(
	ctx: MutationCtx,
	before: Doc<"audio_tracks"> | null,
	trackId: Id<"audio_tracks">
) {
	const after = await ctx.db.get("audio_tracks", trackId);
	if (after && (!before || indexSignature(before) !== indexSignature(after))) {
		await ctx.scheduler.runAfter(0, internal.ai.paths.trackSearch.indexTrack, {
			trackId,
			...(before && { previousNamespaces: trackNamespaces(before) }),
		});
	}
}

const upsertTrackResult = v.object({
	action: v.union(
		v.literal("inserted"),
		v.literal("updated"),
		v.literal("unchanged")
	),
	trackId: v.id("audio_tracks"),
});

export async function upsertTrackRecord(
	ctx: MutationCtx,
	track: Infer<typeof trackUpsertValidator>
): Promise<Infer<typeof upsertTrackResult>> {
	const dropUpload = async (existingKey?: string) => {
		if (track.key !== existingKey) {
			await r2.deleteObject(ctx, track.key);
		}
	};
	const prefix = track.family === "music" ? "music_topic_" : "audio_topic_";
	if (!track.topic.startsWith(prefix)) {
		await dropUpload();
		throw new ConvexError(
			`audio_tracks upsert rejected: slug "${track.slug}" topic "${track.topic}" must start with "${prefix}"`
		);
	}
	const secondary = track.family === "music" ? track.secondaryTopic : undefined;
	if (
		secondary !== undefined &&
		!(secondary.startsWith(prefix) && secondary !== track.topic)
	) {
		await dropUpload();
		throw new ConvexError(
			`audio_tracks upsert rejected: slug "${track.slug}" secondaryTopic "${secondary}" must be another "${prefix}" topic`
		);
	}

	if (
		track.family === "support" &&
		(track.tier ?? 0) >= 3 &&
		!track.safetyReviewedAt
	) {
		await dropUpload();
		throw new ConvexError(
			`audio_tracks upsert rejected: slug "${track.slug}" has tier ${track.tier} with no safetyReviewedAt`
		);
	}

	const existing = await ctx.db
		.query("audio_tracks")
		.withIndex("by_slug", (q) => q.eq("slug", track.slug))
		.unique();
	if (!formatOf(track.key) && track.key !== existing?.key) {
		await dropUpload(existing?.key);
		throw new ConvexError(
			`audio_tracks upsert rejected: slug "${track.slug}" audio "${track.key}" isn't an MP3 or WAV`
		);
	}
	const searchText = trackSearchTextOf(track);

	const reindex = (trackId: Id<"audio_tracks">) =>
		reindexTrack(ctx, existing, trackId);
	const now = Date.now();

	if (!existing) {
		const trackId = await ctx.db.insert("audio_tracks", {
			...track,
			active: true,
			searchText,
			updatedAt: now,
		});
		await reindex(trackId);
		await measurePeaksLater(ctx, { _id: trackId, family: track.family });
		return { action: "inserted", trackId };
	}

	const kept = {
		active: existing.active,
		bestAt: track.bestAt ?? existing.bestAt,
		featured: existing.featured,
		retiredAt: existing.retiredAt,
		searchText,
		updatedAt: now,
	};
	if (existing.sha256 === track.sha256) {
		await dropUpload(existing.key);
		await ctx.db.replace("audio_tracks", existing._id, {
			...track,
			...kept,
			key: existing.key,
			loudness: track.loudness ?? existing.loudness,
			peaks: existing.peaks,
		});
		await reindex(existing._id);
		if (existing.peaks === undefined) {
			await measurePeaksLater(ctx, existing);
		}
		const action =
			existing.thumbSha256 === track.thumbSha256 ? "unchanged" : "updated";
		return { action, trackId: existing._id };
	}

	const oldKey = existing.key;
	await ctx.db.replace("audio_tracks", existing._id, { ...track, ...kept });
	await r2.deleteObject(ctx, oldKey);
	await reindex(existing._id);
	await measurePeaksLater(ctx, existing);
	return { action: "updated", trackId: existing._id };
}

export const upsertTrack = internalMutation({
	args: { track: trackUpsertValidator },
	handler: (ctx, { track }) => upsertTrackRecord(ctx, track),
	returns: upsertTrackResult,
});

export const setTrackThumb = internalMutation({
	args: {
		slug: v.string(),
		thumbhash: v.string(),
		thumbKey: v.string(),
		thumbSha256: v.string(),
	},
	handler: async (ctx, { slug, ...thumb }) => {
		const existing = await ctx.db
			.query("audio_tracks")
			.withIndex("by_slug", (q) => q.eq("slug", slug))
			.unique();
		if (!existing) {
			throw new ConvexError(
				`setTrackThumb: no audio_tracks row for slug "${slug}"`
			);
		}
		await ctx.db.patch("audio_tracks", existing._id, thumb);
		return null;
	},
	returns: v.null(),
});

export const topicUpsertValidator = v.object({
	slug: v.string(),
	thumbhash: v.optional(v.string()),
	thumbKey: v.string(),
	thumbSha256: v.string(),
	title: v.optional(v.string()),
});

export async function upsertTopicRecord(
	ctx: MutationCtx,
	topic: Infer<typeof topicUpsertValidator>
) {
	if (!TOPIC_SLUGS.has(topic.slug)) {
		throw new ConvexError(
			`topics upsert rejected: slug "${topic.slug}" is not a catalogued topic`
		);
	}
	const existing = await ctx.db
		.query("topics")
		.withIndex("by_slug", (q) => q.eq("slug", topic.slug))
		.unique();
	const row = { ...topic, updatedAt: Date.now() };
	if (!existing) {
		return {
			action: "inserted" as const,
			topicId: await ctx.db.insert("topics", row),
		};
	}
	await ctx.db.replace("topics", existing._id, row);
	return { action: "updated" as const, topicId: existing._id };
}

export const upsertTopic = internalMutation({
	args: { topic: topicUpsertValidator },
	handler: (ctx, { topic }) => upsertTopicRecord(ctx, topic),
	returns: v.object({
		action: v.union(v.literal("inserted"), v.literal("updated")),
		topicId: v.id("topics"),
	}),
});
