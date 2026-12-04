/**
 * A maker's pieces (#997): "Your pieces" and the thread read `mine`, and a
 * ready piece plays from `playable`'s link. Only the maker ever gets either.
 */
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { r2 } from "../ai/paths/audioTracks";
import { requireAuth } from "../lib/auth";
import {
	pieceRefusalValidator,
	pieceSectionsValidator,
	wordTimestampValidator,
} from "./validators";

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
	/** Sung pieces have lyrics (#1000); the card says which it is. */
	instrumental: v.boolean(),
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
	instrumental: p.instrumental,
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
	lyrics: v.optional(v.string()),
	released: v.number(),
	requestedAt: v.number(),
	/** The maker's section plan (#1001), for Use these words. */
	sections: v.optional(pieceSectionsValidator),
	state: v.literal("failed"),
});

/**
 * A piece ElevenLabs turned away after the hold (#999): the words asked
 * for, why, and its suggested words when it sent some, for Use this /
 * Edit mine. The hold is back whole; nothing was charged.
 */
const refusedCard = v.object({
	_id: v.id("pieces"),
	description: v.string(),
	lengthS: v.number(),
	lyrics: v.optional(v.string()),
	refusal: pieceRefusalValidator,
	requestedAt: v.number(),
	sections: v.optional(pieceSectionsValidator),
	state: v.literal("refused"),
});

/** A card the thread shows but "Your pieces" never lists. */
const isCleared = (p: PieceRow) =>
	p.state === "failed" || p.state === "refused";

const newestOf = (ctx: QueryCtx, profileId: Id<"emotional_profiles">) =>
	ctx.db
		.query("pieces")
		.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc")
		.take(MINE_LIMIT);

/** The maker's pieces, newest first, one still being made included; never a failed or refused one. */
export const mine = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const pieces = await newestOf(ctx, profile._id);
		return pieces.flatMap((p) =>
			p.state === "failed" || p.state === "refused" ? [] : [cardOf(p, p.state)]
		);
	},
	returns: v.array(pieceCard),
});

/**
 * The composer's thread (#998): `mine`, plus each failed or refused
 * piece's card until the maker dismisses it, reuses its words or it
 * expires.
 */
export const thread = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const pieces = await newestOf(ctx, profile._id);
		return pieces.map((p) => {
			// The words asked for, lyrics (#1000) and section plan (#1001)
			// included, for Use these words.
			const asked = {
				_id: p._id,
				description: p.description,
				lengthS: p.lengthS,
				...(p.lyrics !== undefined && { lyrics: p.lyrics }),
				requestedAt: p.requestedAt,
				...(p.sections && { sections: p.sections }),
			};
			if (p.state === "failed") {
				return { ...asked, released: p.price, state: p.state };
			}
			if (p.state === "refused") {
				return {
					...asked,
					refusal: p.refusal ?? { kind: "harmful" as const },
					state: p.state,
				};
			}
			return cardOf(p, p.state);
		});
	},
	returns: v.array(v.union(pieceCard, failedCard, refusedCard)),
});

/**
 * Clears a failed piece's card (#998): ✕, or "Use these words" once the
 * app has put the words back in the composer; and a refused one's (#999):
 * ✕, Use this or Edit mine. Only the maker's own; anything else, or one
 * already gone, is left as it is.
 */
export const dismiss = mutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const { profile } = await requireAuth(ctx);
		const piece = await ctx.db.get("pieces", pieceId);
		if (piece && isCleared(piece) && piece.emotionalProfileId === profile._id) {
			await ctx.db.delete("pieces", pieceId);
		}
		return null;
	},
	returns: v.null(),
});

/** The maker's own piece once it is ready; anyone else's, or one not ready, is null. */
async function readyOwn(ctx: QueryCtx, pieceId: Id<"pieces">) {
	const { profile } = await requireAuth(ctx);
	const piece = await ctx.db.get("pieces", pieceId);
	return piece?.state === "ready" && piece.emotionalProfileId === profile._id
		? piece
		: null;
}

const lengthSec = (p: PieceRow) =>
	(p.durationMs ?? p.lengthS * MS_PER_S) / MS_PER_S;

/**
 * A ready piece's signed link, for its maker only: anyone else, or a piece
 * not ready, gets null. No Plus gate; apart from the library's
 * `paths.getBoundAudioTrack`, so nothing records a listen.
 */
export const playable = query({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await readyOwn(ctx, pieceId);
		if (!piece?.audioKey) {
			return null;
		}
		return {
			durationSec: lengthSec(piece),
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

/**
 * A ready piece as the full-screen player shows it (#1006), for its maker
 * only: anyone else, or a piece not ready, gets null. A sung piece carries
 * its word timings, which the lyrics follow; an instrumental carries none.
 */
export const listen = query({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await readyOwn(ctx, pieceId);
		if (!piece) {
			return null;
		}
		const words = piece.instrumental ? undefined : piece.wordTimestamps;
		return {
			_id: piece._id,
			durationSec: lengthSec(piece),
			instrumental: piece.instrumental,
			...(piece.peaks && { peaks: piece.peaks }),
			title: piece.title ?? piece.description,
			...(words?.length && { words }),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			_id: v.id("pieces"),
			durationSec: v.number(),
			instrumental: v.boolean(),
			peaks: v.optional(v.array(v.number())),
			title: v.string(),
			words: v.optional(v.array(wordTimestampValidator)),
		})
	),
});
