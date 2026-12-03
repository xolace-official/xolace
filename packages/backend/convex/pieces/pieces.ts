/**
 * A maker's pieces (#997): "Your pieces" and the thread read `mine`, and a
 * ready piece plays from `playable`'s link. Only the maker ever gets either.
 */
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { r2 } from "../ai/paths/audioTracks";
import { requireAuth } from "../lib/auth";

/** The most a maker's list returns: the newest. */
const MINE_LIMIT = 50;
/**
 * One hour, as the library's links: covers a listen and a pause, and the
 * client mints a new link past it (`usePlayback`).
 */
const PIECE_URL_TTL_S = 3600;
const MS_PER_S = 1000;

const pieceCard = v.object({
	_id: v.id("pieces"),
	description: v.string(),
	durationMs: v.optional(v.number()),
	lengthS: v.number(),
	peaks: v.optional(v.array(v.number())),
	price: v.number(),
	requestedAt: v.number(),
	state: v.union(v.literal("waiting"), v.literal("making"), v.literal("ready")),
	title: v.optional(v.string()),
});

type PieceRow = Doc<"pieces">;

/** A piece still on its way or ready, as its card shows it. */
const cardOf = (p: PieceRow, state: "waiting" | "making" | "ready") => ({
	_id: p._id,
	description: p.description,
	durationMs: p.durationMs,
	lengthS: p.lengthS,
	peaks: p.peaks,
	price: p.price,
	requestedAt: p.requestedAt,
	state,
	title: p.title,
});

/**
 * A failed piece's card (#998): the words asked for, so "Use these words"
 * can put them back, and the credits given back (the whole price).
 */
const failedCard = v.object({
	_id: v.id("pieces"),
	description: v.string(),
	lengthS: v.number(),
	released: v.number(),
	requestedAt: v.number(),
	state: v.literal("failed"),
});

const newestOf = (ctx: QueryCtx, profileId: Id<"emotional_profiles">) =>
	ctx.db
		.query("pieces")
		.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc")
		.take(MINE_LIMIT);

/** The maker's pieces, newest first, one still being made included; never a failed one. */
export const mine = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const pieces = await newestOf(ctx, profile._id);
		return pieces.flatMap((p) =>
			p.state === "failed" ? [] : [cardOf(p, p.state)]
		);
	},
	returns: v.array(pieceCard),
});

/**
 * The composer's thread (#998): `mine`, plus each failed piece's card
 * until the maker dismisses it, reuses its words or it expires.
 */
export const thread = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const pieces = await newestOf(ctx, profile._id);
		return pieces.map((p) =>
			p.state === "failed"
				? {
						_id: p._id,
						description: p.description,
						lengthS: p.lengthS,
						released: p.price,
						requestedAt: p.requestedAt,
						state: p.state,
					}
				: cardOf(p, p.state)
		);
	},
	returns: v.array(v.union(pieceCard, failedCard)),
});

/**
 * Clears a failed piece's card (#998): ✕, or "Use these words" once the
 * app has put the words back in the composer. Only the maker's own failed
 * piece; anything else, or one already gone, is left as it is.
 */
export const dismiss = mutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const { profile } = await requireAuth(ctx);
		const piece = await ctx.db.get("pieces", pieceId);
		if (piece?.state === "failed" && piece.emotionalProfileId === profile._id) {
			await ctx.db.delete("pieces", pieceId);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * A ready piece's signed link, for its maker only: anyone else, or a piece
 * not ready, gets null. No Plus gate; apart from the library's
 * `paths.getBoundAudioTrack`, so nothing records a listen.
 */
export const playable = query({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const { profile } = await requireAuth(ctx);
		const piece = await ctx.db.get("pieces", pieceId);
		if (
			!(piece?.audioKey && piece.state === "ready") ||
			piece.emotionalProfileId !== profile._id
		) {
			return null;
		}
		return {
			durationSec: (piece.durationMs ?? piece.lengthS * MS_PER_S) / MS_PER_S,
			expiresAt: Date.now() + PIECE_URL_TTL_S * MS_PER_S,
			url: await r2.getUrl(piece.audioKey, { expiresIn: PIECE_URL_TTL_S }),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			durationSec: v.number(),
			expiresAt: v.number(),
			url: v.string(),
		})
	),
});
