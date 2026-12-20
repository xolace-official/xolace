import { type ObjectType, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireSignedIn } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { attributionFor, familyValidator, thumbUrlFor } from "./catalogue";

export const shelfItemValidator = v.object({
	_id: v.id("audio_tracks"),
	attribution: v.optional(v.string()),
	family: familyValidator,
	slug: v.string(),
	thumbhash: v.optional(v.string()),
	thumbUrl: v.string(),
	title: v.string(),
});

const SHELF_SIZE = 4;
const POOL_SIZE = 12;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export function newPool(tracks: Doc<"audio_tracks">[], now: number) {
	const active = tracks.filter((t) => t.active);
	const fresh = active
		.filter(
			(t): t is Doc<"audio_tracks"> & { newUntil: number } =>
				t.newUntil !== undefined && t.newUntil > now
		)
		.sort((a, b) => b.newUntil - a.newUntil);
	const freshIds = new Set(fresh.map((t) => t._id));
	const recent = active
		.filter((t) => !freshIds.has(t._id))
		.sort((a, b) => b._creationTime - a._creationTime);
	return [...fresh, ...recent].slice(0, POOL_SIZE);
}

export async function readNewPool(ctx: QueryCtx, now: number) {
	const fresh = await ctx.db
		.query("audio_tracks")
		.withIndex("by_active_and_newUntil", (q) =>
			q.eq("active", true).gt("newUntil", now)
		)
		.order("desc")
		.take(POOL_SIZE);
	const freshIds = new Set(fresh.map((t) => t._id));
	const recent = await ctx.db
		.query("audio_tracks")
		.withIndex("by_active", (q) => q.eq("active", true))
		.order("desc")
		.take(POOL_SIZE);
	return newPool(
		[...fresh, ...recent.filter((t) => !freshIds.has(t._id))],
		now
	);
}

export const getNewShelfArgs = {
	day: v.optional(v.number()),
	hour: v.optional(v.number()),
};

/**
 * `day` comes from the client (UTC days since epoch) because a Convex query
 * result is cached until its data changes — `Date.now()` alone never re-runs it.
 */
export async function getNewShelfCore(
	ctx: QueryCtx,
	{ day, hour }: ObjectType<typeof getNewShelfArgs>
) {
	await requireSignedIn(ctx);
	let sent: number | undefined;
	if (hour !== undefined) {
		sent = hour * HOUR_MS;
	} else if (day !== undefined) {
		sent = day * DAY_MS;
	}
	const now = clientNow(sent);

	const pool = await readNewPool(ctx, now);
	const offset = pool.length > 0 && day !== undefined ? day % pool.length : 0;
	const shelf = [...pool.slice(offset), ...pool.slice(0, offset)].slice(
		0,
		SHELF_SIZE
	);

	return await Promise.all(
		shelf.map(async (t) => ({
			_id: t._id,
			attribution: attributionFor(t),
			family: t.family,
			slug: t.slug,
			thumbhash: t.thumbhash,
			thumbUrl: await thumbUrlFor(t.thumbKey),
			title: t.title,
		}))
	);
}

export const getNewShelf = query({
	args: getNewShelfArgs,
	handler: getNewShelfCore,
	returns: v.array(shelfItemValidator),
});

/**
 * `now`: the client's clock, by the hour (`useQueryNow`), for which New
 * tracks are still new. Builds before it omit it.
 */
export const getFeaturedArgs = { now: queryNowArg };

export async function getFeaturedCore(
	ctx: QueryCtx,
	args: ObjectType<typeof getFeaturedArgs>
) {
	await requireSignedIn(ctx);
	const featured = await ctx.db
		.query("audio_tracks")
		.withIndex("by_active_and_featured", (q) =>
			q.eq("active", true).eq("featured", true)
		)
		.order("desc")
		.first();
	const picked = featured ?? (await readNewPool(ctx, clientNow(args.now)))[0];
	if (!picked) {
		return null;
	}

	return {
		_id: picked._id,
		attribution: attributionFor(picked),
		family: picked.family,
		slug: picked.slug,
		thumbhash: picked.thumbhash,
		thumbUrl: await thumbUrlFor(picked.thumbKey),
		title: picked.title,
	};
}

export const getFeatured = query({
	args: getFeaturedArgs,
	handler: getFeaturedCore,
	returns: v.union(shelfItemValidator, v.null()),
});
