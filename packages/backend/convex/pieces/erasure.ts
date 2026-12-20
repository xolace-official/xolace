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

export const PIECE_ERASE_BATCH = 25;

export async function drainPieces(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const now = Date.now();
	const onTheirWay = await piecesOnTheirWay(ctx, profileId);
	for (const piece of onTheirWay) {
		await erasePiece(ctx, piece, now);
	}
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

async function erasePiece(ctx: MutationCtx, piece: Doc<"pieces">, now: number) {
	const onItsWay = piece.state === "waiting" || piece.state === "making";
	if (onItsWay) {
		await releasePieceHold(ctx, piece.holdId, now);
	}
	if (piece.state === "waiting") {
		await giveBackPiece(ctx, piece);
	}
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
