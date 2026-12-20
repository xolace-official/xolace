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

const SHORT_GRACE_MS = 1000;
const MS_PER_S = 1000;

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

const FALLBACK_TITLE_WORDS = 6;
const TITLE_MAX_CHARS = 60;

export const titleFrom = (description: string) =>
	description
		.split(WHITESPACE_RUN)
		.filter(Boolean)
		.slice(0, FALLBACK_TITLE_WORDS)
		.join(" ")
		.slice(0, TITLE_MAX_CHARS);

export const audioKeyOf = (pieceId: Id<"pieces">) =>
	`piece/${pieceId}/audio.mp3`;

async function sha256Of(bytes: Uint8Array<ArrayBuffer>) {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
}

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

export const FAILED_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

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

export async function failPiece(
	ctx: MutationCtx,
	piece: Doc<"pieces">,
	kind: PieceFailure,
	now: number
) {
	await failWithoutStarting(ctx, piece, kind, now);
	await startNext(ctx, now);
}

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
