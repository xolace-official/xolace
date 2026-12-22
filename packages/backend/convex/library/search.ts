import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import {
	activeTopics,
	familyValidator,
	thumbUrlFor,
	trackItems,
	trackItemValidator,
} from "../browse/catalogue";
import { requireAuth } from "../lib/auth";
import { cardItemValidator } from "./cards";
import { isCrisisQuery } from "./crisisTerms";
import { coverOf, toListItem } from "./entries";
import { withCardSignals } from "./reads";
import { asWords } from "./searchText";

const WHITESPACE_RUN = /\s+/;

const MAX_QUERY = 100;
const MAX_RESULTS = 6;

export const queryWords = (asked: string) => asWords(asked.slice(0, MAX_QUERY));
const titleWords = (s: string) =>
	asWords(s)
		.replace(/[^\p{L}\p{N}\s]+/gu, " ")
		.split(WHITESPACE_RUN)
		.filter(Boolean);

export const searchEntries = query({
	args: { query: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const text = queryWords(args.query);
		if (!text) {
			return [];
		}
		const rows = await entriesMatching(ctx, text).take(MAX_RESULTS);
		return await withCardSignals(
			ctx,
			profile._id,
			await Promise.all(rows.map(toListItem))
		);
	},
	returns: v.array(cardItemValidator),
});

export const entriesMatching = (ctx: QueryCtx, text: string) =>
	ctx.db
		.query("library_entries")
		.withSearchIndex("search_searchText", (q) =>
			q.search("searchText", text).eq("active", true)
		);

const tracksMatching = (
	ctx: QueryCtx,
	family: Doc<"audio_tracks">["family"],
	text: string
) =>
	ctx.db
		.query("audio_tracks")
		.withSearchIndex("search_searchText", (q) =>
			q.search("searchText", text).eq("active", true).eq("family", family)
		);

const searchFamily = (
	ctx: QueryCtx,
	family: Doc<"audio_tracks">["family"],
	text: string
) => tracksMatching(ctx, family, text).take(MAX_RESULTS);

const NOTHING = { continueCursor: "", isDone: true, page: [] };

/** Lantern's See all: the same matches as `searchEntries`, a page at a time. */
export const searchEntriesPage = query({
	args: { paginationOpts: paginationOptsValidator, query: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const text = queryWords(args.query);
		if (!text) {
			return NOTHING;
		}
		const result = await entriesMatching(ctx, text).paginate(
			args.paginationOpts
		);
		const items = await Promise.all(result.page.map(toListItem));
		return { ...result, page: await withCardSignals(ctx, profile._id, items) };
	},
	returns: paginationResultValidator(cardItemValidator),
});

/** Support audio's or Music's See all: the same matches as `searchCatalogue`, a page at a time. */
export const searchTracksPage = query({
	args: {
		family: familyValidator,
		paginationOpts: paginationOptsValidator,
		query: v.string(),
	},
	handler: async (ctx, args) => {
		await requireAuth(ctx);
		const text = queryWords(args.query);
		if (!text) {
			return NOTHING;
		}
		const result = await tracksMatching(ctx, args.family, text).paginate(
			args.paginationOpts
		);
		return {
			...result,
			page: await Promise.all(result.page.map(trackItems(ctx))),
		};
	},
	returns: paginationResultValidator(trackItemValidator),
});

const placeValidator = v.object({
	imageUrl: v.optional(v.string()),
	kind: v.union(v.literal("hub"), v.literal("topic")),
	slug: v.string(),
	title: v.string(),
});

async function placesMatching(ctx: QueryCtx, text: string) {
	const words = titleWords(text);
	const matches = (title: string) => {
		const tw = titleWords(title);
		return (
			words.length > 0 && words.every((w) => tw.some((t) => t.startsWith(w)))
		);
	};
	const rank = (title: string) =>
		asWords(title).startsWith(words.join(" ")) ? 0 : 1;

	const [hubs, topics] = await Promise.all([
		ctx.db
			.query("library_hubs")
			.withIndex("by_active", (q) => q.eq("active", true))
			.take(50),
		activeTopics(ctx),
	]);

	return (
		await Promise.all([
			...hubs
				.filter((h) => matches(h.title))
				.map(async (h) => ({
					imageUrl: await coverOf(h),
					kind: "hub" as const,
					slug: h.slug,
					title: h.title,
				})),
			...topics
				.filter((t) => matches(t.title))
				.map(async (t) => ({
					imageUrl: await thumbUrlFor(t.thumbKey),
					kind: "topic" as const,
					slug: t.slug,
					title: t.title,
				})),
		])
	).sort((a, b) => rank(a.title) - rank(b.title));
}

/** Hubs & topics' See all: the same places as `searchCatalogue`, without its track searches. */
export const searchPlaces = query({
	args: { query: v.string() },
	handler: async (ctx, args) => {
		await requireAuth(ctx);
		const text = queryWords(args.query);
		if (!text) {
			return [];
		}
		return await placesMatching(ctx, text);
	},
	returns: v.array(placeValidator),
});

/**
 * The Support audio, Music, and Hubs & topics sections, plus whether the query
 * gets the Need someone now? row.
 */
export const searchCatalogue = query({
	args: { query: v.string() },
	handler: async (ctx, args) => {
		await requireAuth(ctx);
		const text = queryWords(args.query);
		if (!text) {
			return { music: [], needSomeone: false, places: [], support: [] };
		}

		const [support, music, places] = await Promise.all([
			searchFamily(ctx, "support", text),
			searchFamily(ctx, "music", text),
			placesMatching(ctx, text),
		]);

		const toItem = trackItems(ctx);
		return {
			music: await Promise.all(music.map(toItem)),
			needSomeone: isCrisisQuery(args.query),
			places,
			support: await Promise.all(support.map(toItem)),
		};
	},
	returns: v.object({
		music: v.array(trackItemValidator),
		/** The query matched a crisis term: show the Need someone now? row. */
		needSomeone: v.boolean(),
		places: v.array(placeValidator),
		support: v.array(trackItemValidator),
	}),
});
