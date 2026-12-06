/**
 * A maker's pieces (#997): "Your pieces" reads `minePage`, the thread reads
 * `thread`, and a ready piece plays from `playable`'s link. Only the maker
 * ever gets any of them.
 */
import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { r2 } from "../ai/paths/audioTracks";
import { requireAuth } from "../lib/auth";
import { ERROR_CODES, PIECE_TITLE_MAX_CHARS } from "../lib/shared";
import { ageBucketOf, capturePiece } from "./analytics";
import { forgetOnTwig } from "./kindling";
import { countRemoval } from "./limits";
import {
	pieceOriginValidator,
	pieceRefusalValidator,
	pieceSectionsValidator,
	wordTimestampValidator,
} from "./validators";

/** The most `mine`, the thread and the unseen notices read: the newest. */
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
	/** A ready piece its maker hasn't played yet (#1005): the card says "New". */
	isNew: v.optional(v.boolean()),
	lengthS: v.number(),
	/** The maker's lyrics as sent (#1007), for Make again; none for an instrumental. */
	lyrics: v.optional(v.string()),
	/** Where it was started (#1010), for the app's playback events (#1011). */
	origin: pieceOriginValidator,
	peaks: v.optional(v.array(v.number())),
	price: v.number(),
	requestedAt: v.number(),
	/** The maker's section plan as sent (#1007), for Make again. */
	sections: v.optional(pieceSectionsValidator),
	state: v.union(v.literal("waiting"), v.literal("making"), v.literal("ready")),
	title: v.optional(v.string()),
});

type PieceRow = Doc<"pieces">;

/** The title a piece shows: the maker's own (#1007), else ElevenLabs'. */
const titleOf = (p: PieceRow) => p.renamedTitle ?? p.title;

/**
 * A piece still on its way or ready, as its card shows it, with the words
 * the maker asked for (never what ElevenLabs made of them), which Make
 * again puts back in the composer (#1007), offline too.
 */
const cardOf = (p: PieceRow, state: "waiting" | "making" | "ready") => ({
	_id: p._id,
	description: p.description,
	durationMs: p.durationMs,
	instrumental: p.instrumental,
	...(state === "ready" && { isNew: p.playedAt === undefined }),
	lengthS: p.lengthS,
	...(p.lyrics !== undefined && { lyrics: p.lyrics }),
	origin: p.origin,
	peaks: p.peaks,
	price: p.price,
	requestedAt: p.requestedAt,
	...(p.sections && { sections: p.sections }),
	state,
	title: titleOf(p),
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
export const isCleared = (p: PieceRow) =>
	p.state === "failed" || p.state === "refused";

/** The maker's pieces, newest first. */
const newestFirst = (ctx: QueryCtx, profileId: Id<"emotional_profiles">) =>
	ctx.db
		.query("pieces")
		.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc");

/** The maker's newest pieces, newest first: what the thread and the unseen notices read. */
export const newestOf = (ctx: QueryCtx, profileId: Id<"emotional_profiles">) =>
	newestFirst(ctx, profileId).take(MINE_LIMIT);

/** The cards "Your pieces" lists: one still being made included, never a failed or refused one. */
const listed = (pieces: PieceRow[]) =>
	pieces.flatMap((p) =>
		p.state === "failed" || p.state === "refused" ? [] : [cardOf(p, p.state)]
	);

/**
 * The maker's newest pieces, for app builds from before `minePage`: only the
 * newest 50 rows, failed and refused ones counted, so older pieces never
 * show.
 *
 * @deprecated Read `minePage`.
 */
// DEPRECATED(remove-after: app >= first version whose Your pieces reads `minePage`):
// capped at the newest 50 rows; replaced by the paginated `minePage`.
export const mine = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		return listed(await newestOf(ctx, profile._id));
	},
	returns: v.array(pieceCard),
});

/**
 * "Your pieces", a page at a time, newest first, back to the maker's first
 * piece: one still being made included, never a failed or refused one. Those
 * are dropped after the page is read, so a page can come back short, or
 * empty, with more behind it.
 */
export const minePage = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const { profile } = await requireAuth(ctx);
		const result = await newestFirst(ctx, profile._id).paginate(paginationOpts);
		return { ...result, page: listed(result.page) };
	},
	returns: paginationResultValidator(pieceCard),
});

/**
 * One ready piece as its card, for its maker only: the full-screen player's
 * ⋯ menu (#1007), wherever the piece sits in the list. Anyone else's, or
 * one not ready, is null.
 */
export const card = query({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await readyOwn(ctx, pieceId);
		return piece ? cardOf(piece, "ready") : null;
	},
	returns: v.union(v.null(), pieceCard),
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
			// Its Kindling twig offers again (#1010).
			await forgetOnTwig(ctx, piece);
			await ctx.db.delete("pieces", pieceId);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Renames a maker's ready piece (#1007): up to 60 characters once trimmed,
 * never blank, and no words check (only its maker ever sees it). What
 * ElevenLabs called it is kept. Anyone else's piece, or one not ready, is
 * left as it is.
 */
export const rename = mutation({
	args: { pieceId: v.id("pieces"), title: v.string() },
	handler: async (ctx, { pieceId, title }) => {
		const renamed = title.trim();
		// Characters as the app's field counts them (code points), so an
		// emoji is one.
		if (!renamed || [...renamed].length > PIECE_TITLE_MAX_CHARS) {
			throw new ConvexError({
				code: ERROR_CODES.invalidPieceTitle,
				message: `A piece's title needs a word or two, up to ${PIECE_TITLE_MAX_CHARS} characters.`,
			});
		}
		const piece = await readyOwn(ctx, pieceId);
		if (piece) {
			await ctx.db.patch("pieces", pieceId, { renamedTitle: renamed });
			await capturePiece(ctx, "piece_renamed", piece.emotionalProfileId, {
				pieceId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Deletes a maker's ready piece for good (#1007), after the app asked once:
 * the row and its audio in R2. No credits come back, it still counts toward
 * the day's ten, and its credit
 * activity line stays, no longer linking here. A piece Make again made
 * from it keeps going. Anyone else's piece, or one not ready yet, is left
 * as it is (a failed or refused card goes by `dismiss`).
 */
export const remove = mutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await readyOwn(ctx, pieceId);
		if (piece) {
			if (piece.audioKey) {
				await r2.deleteObject(ctx, piece.audioKey);
			}
			await ctx.db.delete("pieces", pieceId);
			const profile = await ctx.db.get(
				"emotional_profiles",
				piece.emotionalProfileId
			);
			const now = Date.now();
			if (profile) {
				await countRemoval(ctx, profile, piece.requestedAt, now);
			}
			await capturePiece(ctx, "piece_deleted", piece.emotionalProfileId, {
				age_bucket: ageBucketOf(now - (piece.readyAt ?? piece.requestedAt)),
				pieceId,
				played: piece.playedAt !== undefined,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** The maker's own piece once it is ready; anyone else's, or one not ready, is null. */
export async function readyOwn(ctx: QueryCtx, pieceId: Id<"pieces">) {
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
			isNew: piece.playedAt === undefined,
			origin: piece.origin,
			...(piece.peaks && { peaks: piece.peaks }),
			title: titleOf(piece) ?? piece.description,
			...(words?.length && { words }),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			_id: v.id("pieces"),
			durationSec: v.number(),
			instrumental: v.boolean(),
			/** Not played yet (#1005), for the app's `first_play` (#1011). */
			isNew: v.optional(v.boolean()),
			/** Where it was started (#1010), for the app's playback events (#1011). */
			origin: pieceOriginValidator,
			peaks: v.optional(v.array(v.number())),
			title: v.string(),
			words: v.optional(v.array(wordTimestampValidator)),
		})
	),
});
