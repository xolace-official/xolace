/**
 * What a data wipe and account deletion do to a maker's pieces (#1008):
 * every piece goes, with its audio in R2. Both jobs call `drainPieces` once
 * a pass; it takes one bounded batch and says whether it was full, the shape
 * every step in `convex/jobs` has. Retention and Plus never reach here.
 * `erasedAt` tells the app when, so it drops the composer's words it kept
 * from before.
 */
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type MutationCtx, query } from "../_generated/server";
import { r2 } from "../ai/paths/audioTracks";
import { refill, releaseHold } from "../credits/credits";
import { requireAuth } from "../lib/auth";
import { audioKeyOf, releasePieceHold } from "./making";
import { giveBackPiece } from "./pause";
import { startNext } from "./queue";

type ProfileId = Id<"emotional_profiles">;

/**
 * Pieces one pass erases. Each can be an R2 delete and a credit release, so
 * fewer than the jobs' 100 rows.
 */
export const PIECE_ERASE_BATCH = 25;

/**
 * One batch of the maker's pieces, each with its audio, then, once none are
 * left, any piece hold still open and the count of pieces deleted today. A piece still waiting or being made goes
 * first, ahead of older ones, so it is never made: its whole hold goes
 * back, anything already uploaded under its key goes, and a making job that
 * finishes later finds no row, so it charges nothing and deletes what it
 * stored (`making.settle`). Taken in a later pass, its job could settle in
 * between and charge for a piece the drain then deletes. A waiting piece's
 * minutes go back too; one being made keeps them counted toward the
 * month's ceiling, since ElevenLabs may already be making it. True when a
 * batch was full.
 */
export async function drainPieces(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const now = Date.now();
	const onTheirWay = await piecesOnTheirWay(ctx, profileId);
	for (const piece of onTheirWay) {
		await erasePiece(ctx, piece, now);
	}
	// Its slot goes to the next maker's waiting piece, as the stuck-piece
	// sweep does.
	if (onTheirWay.length > 0) {
		await startNext(ctx, now);
	}
	const rest =
		onTheirWay.length < PIECE_ERASE_BATCH
			? await ctx.db
					.query("pieces")
					.withIndex("by_emotionalProfileId_and_requestedAt", (q) =>
						q.eq("emotionalProfileId", profileId)
					)
					.take(PIECE_ERASE_BATCH - onTheirWay.length)
			: [];
	for (const piece of rest) {
		await erasePiece(ctx, piece, now);
	}
	if (onTheirWay.length + rest.length === PIECE_ERASE_BATCH) {
		return true;
	}
	// With every piece gone, a hold still open has no piece on its way (the
	// sweep's case, or one left mid-flight): released whole.
	const holds = await ctx.db
		.query("credit_holds")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(PIECE_ERASE_BATCH);
	for (const hold of holds) {
		await refill(ctx, profileId, now);
		await releaseHold(ctx, hold, now);
	}
	if (holds.length === PIECE_ERASE_BATCH) {
		return true;
	}
	// The count of today's deleted pieces (#1007): one row at most.
	const removals = await ctx.db
		.query("piece_removals")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();
	if (removals) {
		await ctx.db.delete("piece_removals", removals._id);
	}
	return false;
}

/** The maker's pieces still waiting or being made, at most one batch. */
async function piecesOnTheirWay(ctx: MutationCtx, profileId: ProfileId) {
	const pieces: Doc<"pieces">[] = [];
	for (const state of ["waiting", "making"] as const) {
		pieces.push(
			...(await ctx.db
				.query("pieces")
				.withIndex("by_emotionalProfileId_and_state", (q) =>
					q.eq("emotionalProfileId", profileId).eq("state", state)
				)
				.take(PIECE_ERASE_BATCH - pieces.length))
		);
	}
	return pieces;
}

/** One piece and its audio; one on its way gives its hold back first. */
async function erasePiece(ctx: MutationCtx, piece: Doc<"pieces">, now: number) {
	const onItsWay = piece.state === "waiting" || piece.state === "making";
	if (onItsWay) {
		await releasePieceHold(ctx, piece.holdId, now);
	}
	if (piece.state === "waiting") {
		await giveBackPiece(ctx, piece);
	}
	// A failed or refused piece's audio went when it did; one on its way
	// may have some already, under the key it would be kept at.
	const audioKey = piece.audioKey ?? (onItsWay && audioKeyOf(piece._id));
	if (audioKey) {
		await r2.deleteObject(ctx, audioKey);
	}
	await ctx.db.delete("pieces", piece._id);
}

/**
 * When Xolace last began erasing the caller's content: a data wipe they
 * asked for, or their account's deletion starting to drain. Null if never.
 * The app drops the composer's words it kept from before it, whichever
 * device asked.
 */
export const erasedAt = query({
	args: {},
	handler: async (ctx) => (await requireAuth(ctx)).profile.erasedAt ?? null,
	returns: v.union(v.number(), v.null()),
});
