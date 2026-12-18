import { type ObjectType, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireSignedIn } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { attributionFor, familyValidator, thumbUrlFor } from "./catalogue";

/**
 * Browse hub reads (#338, docs/paths-v1.md §9.3). Open to every signed-in
 * user — the free-user gate is on playback (the `player` route, #340), not
 * on browsing (§9.4) — so the `browse/` reads never call `requirePremium`.
 */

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

/**
 * The New shelf's rotation pool: tracks still inside their `newUntil` window
 * (newest window first), topped up with the most recently ingested active
 * tracks so the shelf never empties once every window has passed — it did,
 * on 2026-10-17, when the whole prod manifest's staggered `newUntil`s ran out.
 * Pass it rows newest-first. `readNewPool` reads just the rows it needs;
 * `getForHour` passes the tracks it has already read.
 */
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

/**
 * `newPool` over the catalogue, reading at most `2 * POOL_SIZE` rows instead
 * of every track: each call used to read all of `audio_tracks` (442 rows in
 * prod) to show four, and it is the hub's most-read query. The fresh rows come
 * off `by_active_and_newUntil`, latest window first; the top-up off
 * `by_active`, newest first. With `f` fresh rows the pool needs `POOL_SIZE - f`
 * others, and the newest `POOL_SIZE` hold at least that many after skipping
 * the fresh ones.
 */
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
 * The New shelf: `SHELF_SIZE` tracks from `newPool`, rotated one step per
 * `day`. `day` comes from the client (UTC days since epoch) because a
 * Convex query result is cached until its data changes — `Date.now()` alone
 * never re-runs it, which is why the shelf sat frozen. `hour` (UTC hours
 * since epoch) is the `newUntil` expiry clock — `day` alone would keep a
 * track fresh until the next UTC midnight. Pre-`day` clients get the pool's
 * head, unrotated. Reused for the Discovery strip (§9.5).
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

/**
 * Browse hub hero: the hand-picked `featured` active track, if any — set from
 * the Convex dashboard; when several are flagged the newest wins. Falls back
 * to the head of the New pool, so an unflagged catalogue still shows
 * something.
 */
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
