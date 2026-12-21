import type { QueryCtx } from "../_generated/server";
import { SPECIALTIES } from "../lib/specialties";
import type { KitItem } from "./validators";

/**
 * Whether the content a Xolace item points at is still there: an active,
 * unretired exercise, track or read by its key, a known specialty, a ready
 * piece. A vent, a reflection and a plain item always are. Content that's gone
 * turns the item into a plain item marked unavailable (#1183).
 */
export async function contentAvailable(
	ctx: QueryCtx,
	item: Pick<KitItem, "kind"> & { contentKey?: string }
): Promise<boolean> {
	const key = item.contentKey;
	switch (item.kind) {
		case "exercise": {
			const exercise = key
				? await ctx.db
						.query("exercises")
						.withIndex("by_title", (q) => q.eq("title", key))
						.first()
				: null;
			return exercise?.active === true;
		}
		case "track": {
			const track = key
				? await ctx.db
						.query("audio_tracks")
						.withIndex("by_slug", (q) => q.eq("slug", key))
						.first()
				: null;
			return track?.active === true && track.retiredAt === undefined;
		}
		case "read": {
			const read = key
				? await ctx.db
						.query("library_entries")
						.withIndex("by_slug", (q) => q.eq("slug", key))
						.first()
				: null;
			return read?.active === true && read.retiredAt === undefined;
		}
		case "xolacer":
			return SPECIALTIES.some((s) => s.slug === key);
		case "piece": {
			const id = key ? ctx.db.normalizeId("pieces", key) : null;
			const piece = id ? await ctx.db.get("pieces", id) : null;
			return piece?.state === "ready";
		}
		default:
			return true;
	}
}
