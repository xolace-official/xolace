import { type ObjectType, v } from "convex/values";
import { type QueryCtx, query } from "../_generated/server";
import { topicTitle } from "../ai/paths/catalog";
import { requireSignedIn } from "../lib/auth";
import {
	activeTopics,
	thumbUrlFor,
	topicTracks,
	trackItems,
	trackItemValidator,
} from "./catalogue";

export const topicTileValidator = v.object({
	musicCount: v.number(),
	slug: v.string(),
	supportCount: v.number(),
	thumbhash: v.optional(v.string()),
	thumbUrl: v.string(),
	title: v.string(),
});

export async function getTopicsCore(ctx: QueryCtx) {
	await requireSignedIn(ctx);
	return await Promise.all(
		(await activeTopics(ctx)).map(async ({ thumbKey, ...t }) => ({
			...t,
			thumbUrl: await thumbUrlFor(thumbKey),
		}))
	);
}

export const getTopics = query({
	args: {},
	handler: getTopicsCore,
	returns: v.array(topicTileValidator),
});

export const topicSlugArgs = { slug: v.string() };

export async function getTopicTitleCore(
	ctx: QueryCtx,
	args: ObjectType<typeof topicSlugArgs>
) {
	await requireSignedIn(ctx);
	const row = await ctx.db
		.query("topics")
		.withIndex("by_slug", (q) => q.eq("slug", args.slug))
		.unique();
	return row?.title || topicTitle(args.slug);
}

export async function getTopicCore(
	ctx: QueryCtx,
	args: ObjectType<typeof topicSlugArgs>
) {
	await requireSignedIn(ctx);
	return await Promise.all(
		(await topicTracks(ctx, args.slug)).map(trackItems(ctx))
	);
}

export const getTopic = query({
	args: topicSlugArgs,
	handler: getTopicCore,
	returns: v.array(trackItemValidator),
});

export const topicHeaderValidator = v.object({
	/** Music tracks listed here, its secondary-topic tracks included (getTopic's rows). */
	musicCount: v.number(),
	slug: v.string(),
	/** Spoken tracks: singles and series episodes. */
	supportCount: v.number(),
	thumbhash: v.optional(v.string()),
	thumbUrl: v.string(),
	title: v.string(),
});

/**
 * The topic page's cover: title, cover art and its ThumbHash, and the count
 * line ("12 spoken · 8 music"). Same fields and rules as the topic's
 * `getTopics` tile: the `topics` row's curated title and cover, else the
 * slug-derived title and the first active track's art.
 *
 * `null` when the topic has no active track (unknown slug, or every track
 * retired): the grid doesn't show it either, and `getTopic` returns no rows.
 * A `topics` row alone doesn't publish a topic.
 */
export const getTopicHeader = query({
	args: topicSlugArgs,
	handler: async (ctx, args) => {
		await requireSignedIn(ctx);
		const tracks = await topicTracks(ctx, args.slug);
		const [first] = tracks;
		if (!first) {
			return null;
		}
		const row = await ctx.db
			.query("topics")
			.withIndex("by_slug", (q) => q.eq("slug", args.slug))
			.first();
		const cover = row ?? first;
		const supportCount = tracks.filter((t) => t.family === "support").length;
		return {
			musicCount: tracks.length - supportCount,
			slug: args.slug,
			supportCount,
			thumbhash: cover.thumbhash,
			thumbUrl: await thumbUrlFor(cover.thumbKey),
			title: row?.title || topicTitle(args.slug),
		};
	},
	returns: v.union(topicHeaderValidator, v.null()),
});
