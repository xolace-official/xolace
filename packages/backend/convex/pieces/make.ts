/**
 * Generate (#997): the one tap that holds credits and starts a piece. Later
 * tickets add their checks here, before the hold, and their outcomes to
 * `generateResult` (refusals, the daily cap, the pause, a stale tap).
 */
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { mutation, type QueryCtx } from "../_generated/server";
import { holdFixed, refill } from "../credits/credits";
import { requireAuth } from "../lib/auth";
import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	piecePrice,
} from "../lib/shared";
import { PIECE_MODEL_ID } from "./provider";

/**
 * What a generate did. `started`: the piece is held and on its way (a
 * repeated tap returns the same piece). `busy`: another piece is still
 * making; nothing was held. `short`: the balance can't cover the price.
 * `priceChanged`: the price shown isn't the server's; nothing was held.
 */
const generateResult = v.union(
	v.object({ outcome: v.literal("started"), pieceId: v.id("pieces") }),
	v.object({ outcome: v.literal("busy"), pieceId: v.id("pieces") }),
	v.object({
		outcome: v.literal("short"),
		price: v.number(),
		total: v.number(),
	}),
	v.object({ outcome: v.literal("priceChanged"), price: v.number() })
);

/** The maker's piece still waiting or being made, if any: one at a time. */
export async function makingPiece(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) {
	for (const state of ["waiting", "making"] as const) {
		const piece = await ctx.db
			.query("pieces")
			.withIndex("by_emotionalProfileId_and_state", (q) =>
				q.eq("emotionalProfileId", profileId).eq("state", state)
			)
			.first();
		if (piece) {
			return piece;
		}
	}
	return null;
}

/**
 * Checks, in order: who's asking, a repeated tap, another piece making, the
 * price shown, the balance. Then inserts the piece, holds its price under
 * the piece's id, and schedules the making, which carries on whatever the
 * maker does next: there is no cancel.
 */
export const generate = mutation({
	args: {
		description: v.string(),
		lengthS: v.number(),
		price: v.number(),
		requestId: v.string(),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const description = args.description.trim();
		if (
			!description ||
			description.length > PIECE_DESCRIPTION_MAX_CHARS ||
			!(PIECE_LENGTHS_S as readonly number[]).includes(args.lengthS)
		) {
			throw new ConvexError({
				code: "invalid_piece",
				message: "A piece needs words and one of the offered lengths.",
			});
		}
		const repeated = await ctx.db
			.query("pieces")
			.withIndex("by_emotionalProfileId_and_requestId", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("requestId", args.requestId)
			)
			.first();
		if (repeated) {
			return { outcome: "started" as const, pieceId: repeated._id };
		}
		const making = await makingPiece(ctx, profile._id);
		if (making) {
			return { outcome: "busy" as const, pieceId: making._id };
		}
		const price = piecePrice(args.lengthS);
		if (args.price !== price) {
			return { outcome: "priceChanged" as const, price };
		}
		const now = Date.now();
		const { total } = await refill(ctx, profile._id, now);
		if (total < price) {
			return { outcome: "short" as const, price, total };
		}
		const pieceId = await ctx.db.insert("pieces", {
			description,
			emotionalProfileId: profile._id,
			instrumental: true,
			lengthS: args.lengthS,
			modelId: PIECE_MODEL_ID,
			origin: "make",
			price,
			requestedAt: now,
			requestId: args.requestId,
			state: "waiting",
		});
		const holdId = await holdFixed(ctx, {
			amount: price,
			kind: "piece",
			now,
			profileId: profile._id,
			subject: pieceId,
		});
		await ctx.db.patch("pieces", pieceId, { holdId });
		await ctx.scheduler.runAfter(0, internal.pieces.making.make, { pieceId });
		return { outcome: "started" as const, pieceId };
	},
	returns: generateResult,
});
