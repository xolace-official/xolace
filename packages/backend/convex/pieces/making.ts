/**
 * Making a piece (#997), scheduled by generate: ask the provider, store the
 * MP3 unchanged in R2 under the piece's own prefix with its sha256, then
 * settle: charge the held price (less, for a piece that came back short)
 * and mark the piece ready. Any error
 * releases the whole hold instead; so does ElevenLabs refusing the words
 * (#999), which isn't a failure. Both made and failed pieces are counted
 * for staff (./usage, #1004). Scheduled actions run at most once, so a
 * piece stuck past a deadline needs the sweep (#998).
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	type MutationCtx,
} from "../_generated/server";
import { r2 } from "../ai/paths/audioTracks";
import { composePiece, isTimeout } from "../ai/pieces/provider";
import { completeHold, refill, releaseHold } from "../credits/credits";
import {
	captureFailed,
	capturePiece,
	captureRefused,
	planOf,
	waitBucketOf,
} from "./analytics";
import { tellMaker } from "./notice";
import { giveBackPiece } from "./pause";
import { startNext } from "./queue";
import { PieceRefused } from "./refusal";
import { countRefusal } from "./refusals";
import { countFailure, countMade } from "./usage";
import {
	type PieceFailure,
	pieceFailureValidator,
	pieceRefusalValidator,
	pieceSectionsValidator,
	songMetadataValidator,
	wordTimestampValidator,
} from "./validators";

const WHITESPACE_RUN = /\s+/;

/** How short of its length a piece may come back and still cost its price. */
const SHORT_GRACE_MS = 1000;
const MS_PER_S = 1000;

/**
 * What a piece costs once made: its price, or, more than a second short of
 * its length, the share of the price it delivered (rounded, as `piecePrice`
 * rounds). Never more than the price.
 */
function chargeFor(
	piece: { price: number; lengthS: number },
	durationMs: number
) {
	const lengthMs = piece.lengthS * MS_PER_S;
	if (durationMs >= lengthMs - SHORT_GRACE_MS) {
		return piece.price;
	}
	return Math.round((piece.price * Math.max(0, durationMs)) / lengthMs);
}

/** A title from the description when ElevenLabs sends none (#985). */
const FALLBACK_TITLE_WORDS = 6;
/** A piece's title, at its longest (#985: renames are 60 characters too). */
const TITLE_MAX_CHARS = 60;

export const titleFrom = (description: string) =>
	description
		.split(WHITESPACE_RUN)
		.filter(Boolean)
		.slice(0, FALLBACK_TITLE_WORDS)
		.join(" ")
		.slice(0, TITLE_MAX_CHARS);

/** Where a piece's MP3 lives: its own prefix, so deleting it is one prefix. */
export const audioKeyOf = (pieceId: Id<"pieces">) =>
	`piece/${pieceId}/audio.mp3`;

async function sha256Of(bytes: Uint8Array<ArrayBuffer>) {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
}

/**
 * The making begins: what to ask for, for a piece the queue started
 * (`queue.startNext`), or null when it isn't being made any more (the sweep
 * failed it). Stamps `makingAt` again, so the sweep's deadline runs from
 * here, where the provider's own does, and never from the queue's start
 * however late the scheduler got to this.
 */
export const begin = internalMutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		if (piece?.state !== "making") {
			return null;
		}
		await ctx.db.patch("pieces", pieceId, { makingAt: Date.now() });
		return {
			description: piece.description,
			lengthS: piece.lengthS,
			...(piece.lyrics !== undefined && { lyrics: piece.lyrics }),
			...(piece.sections && { sections: piece.sections }),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			description: v.string(),
			lengthS: v.number(),
			lyrics: v.optional(v.string()),
			sections: v.optional(pieceSectionsValidator),
		})
	),
});

export const make = internalAction({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const job = await ctx.runMutation(internal.pieces.making.begin, {
			pieceId,
		});
		if (!job) {
			return null;
		}
		// Where it got to, so a failure says which kind it was.
		let stage: "provider" | "storage" = "provider";
		try {
			const composed = await composePiece(job);
			const sha256 = await sha256Of(composed.audio);
			stage = "storage";
			const audioKey = await r2.store(ctx, composed.audio, {
				key: audioKeyOf(pieceId),
				type: "audio/mpeg",
			});
			await ctx.runMutation(internal.pieces.making.settle, {
				audioKey,
				c2pa: composed.c2pa,
				compositionPlan: composed.compositionPlan,
				durationMs: composed.durationMs,
				modelId: composed.modelId,
				peaks: composed.peaks,
				pieceId,
				providerRequestId: composed.requestId,
				sha256,
				songMetadata: composed.songMetadata,
				wordTimestamps: composed.wordTimestamps,
			});
		} catch (err) {
			if (err instanceof PieceRefused) {
				await ctx.runMutation(internal.pieces.making.refuse, {
					pieceId,
					refusal: err.refusal,
				});
				return null;
			}
			console.error("[pieces] making failed", pieceId, err);
			await ctx.runMutation(internal.pieces.making.fail, {
				kind: stage === "provider" && isTimeout(err) ? "timeout" : stage,
				pieceId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Charges the held price, or what a short piece delivered of it
 * (`chargeFor`), and marks the piece ready. Once only.
 */
export const settle = internalMutation({
	args: {
		audioKey: v.string(),
		c2pa: v.boolean(),
		compositionPlan: v.optional(v.string()),
		durationMs: v.number(),
		modelId: v.string(),
		peaks: v.optional(v.array(v.number())),
		pieceId: v.id("pieces"),
		providerRequestId: v.optional(v.string()),
		sha256: v.string(),
		songMetadata: v.optional(songMetadataValidator),
		wordTimestamps: v.optional(v.array(wordTimestampValidator)),
	},
	handler: async (ctx, { pieceId, ...made }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		if (!piece || piece.state === "failed") {
			// The sweep failed it while the action ran on: nothing to charge,
			// and nothing of it kept.
			await r2.deleteObject(ctx, made.audioKey);
			return null;
		}
		if (piece.state !== "making") {
			return null;
		}
		const now = Date.now();
		const hold =
			piece.holdId && (await ctx.db.get("credit_holds", piece.holdId));
		const credits = hold ? chargeFor(piece, made.durationMs) : 0;
		if (hold) {
			await completeHold(ctx, hold, now, credits);
		}
		await countMade(ctx, piece, { credits, madeMs: made.durationMs, now });
		await ctx.db.patch("pieces", pieceId, {
			...made,
			generatedAt: now,
			holdId: undefined,
			readyAt: now,
			state: "ready",
			title: made.songMetadata?.title ?? titleFrom(piece.description),
		});
		await tellMaker(ctx, pieceId);
		await startNext(ctx, now);
		await capturePiece(
			ctx,
			"piece_ready",
			piece.emotionalProfileId,
			async () => ({
				// Charged less than its price: it came back over a second short.
				duration_short:
					made.durationMs < piece.lengthS * MS_PER_S - SHORT_GRACE_MS,
				length_s: piece.lengthS,
				pieceId,
				plan: await planOf(ctx, piece.emotionalProfileId),
				price: piece.price,
				wait_bucket: waitBucketOf(now - piece.requestedAt),
			})
		);
		return null;
	},
	returns: v.null(),
});

/** Gives a piece's whole hold back, refilling first as a release must. */
export async function releasePieceHold(
	ctx: MutationCtx,
	holdId: Id<"credit_holds"> | undefined,
	now: number
) {
	const hold = holdId && (await ctx.db.get("credit_holds", holdId));
	if (hold) {
		await refill(ctx, hold.emotionalProfileId, now);
		await releaseHold(ctx, hold, now);
	}
}

/** How long a failed piece's card stays, unless the maker clears it first. */
export const FAILED_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Fails a piece still waiting or being made: the whole hold back, the
 * piece's audio deleted at once (by its key, so a partial upload goes too),
 * the piece failed with its kind, and its card set to go in 7 days. A ready
 * or failed piece is left as it is. Starts no queued piece: the sweep fails
 * many and fills the free slots once, after (`failPiece` does it for one).
 */
export async function failWithoutStarting(
	ctx: MutationCtx,
	piece: Doc<"pieces">,
	kind: PieceFailure,
	now: number
) {
	if (piece.state === "ready" || piece.state === "failed") {
		return;
	}
	await releasePieceHold(ctx, piece.holdId, now);
	await giveBackPiece(ctx, piece);
	await r2.deleteObject(ctx, audioKeyOf(piece._id));
	await ctx.db.patch("pieces", piece._id, {
		failedAt: now,
		failure: kind,
		holdId: undefined,
		state: "failed",
	});
	await countFailure(ctx, kind, now);
	await captureFailed(ctx, piece, kind);
	await ctx.scheduler.runAfter(FAILED_KEPT_MS, internal.pieces.failure.expire, {
		pieceId: piece._id,
	});
	await tellMaker(ctx, piece._id);
}

/** `failWithoutStarting`, then the freed slot goes to the next queued piece. */
export async function failPiece(
	ctx: MutationCtx,
	piece: Doc<"pieces">,
	kind: PieceFailure,
	now: number
) {
	await failWithoutStarting(ctx, piece, kind, now);
	await startNext(ctx, now);
}

/**
 * Any error, timeout or storage failure, from the making action:
 * `failPiece`. Once only.
 */
export const fail = internalMutation({
	args: {
		kind: v.optional(pieceFailureValidator),
		pieceId: v.id("pieces"),
	},
	handler: async (ctx, { kind = "provider", pieceId }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		if (piece) {
			await failPiece(ctx, piece, kind, Date.now());
		}
		return null;
	},
	returns: v.null(),
});

/**
 * ElevenLabs turned the words away (#999): not a failure. The whole hold
 * goes back, the refusal is counted by kind, and the card shows why (with
 * ElevenLabs' suggested words, if it sent some) until Use this, Edit mine,
 * ✕ or 7 days. Only a piece still waiting or being made; once only.
 */
export const refuse = internalMutation({
	args: { pieceId: v.id("pieces"), refusal: pieceRefusalValidator },
	handler: async (ctx, { pieceId, refusal }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		if (!(piece?.state === "waiting" || piece?.state === "making")) {
			return null;
		}
		const now = Date.now();
		await releasePieceHold(ctx, piece.holdId, now);
		await giveBackPiece(ctx, piece);
		await ctx.db.patch("pieces", pieceId, {
			holdId: undefined,
			refusal,
			refusedAt: now,
			state: "refused",
		});
		await countRefusal(ctx, refusal.kind, now);
		await captureRefused(
			ctx,
			piece.emotionalProfileId,
			refusal.kind,
			piece.lengthS
		);
		await tellMaker(ctx, pieceId);
		await ctx.scheduler.runAfter(
			FAILED_KEPT_MS,
			internal.pieces.failure.expire,
			{
				pieceId,
			}
		);
		await startNext(ctx, now);
		return null;
	},
	returns: v.null(),
});
