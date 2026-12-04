/**
 * When a piece fails (#998): its card stays with the maker's words until
 * they dismiss it, reuse the words or 7 days pass, and nothing of it is
 * charged. The making action fails a piece through `making.fail`; this
 * module fails the pieces nothing is still making, and clears failed cards.
 * Both fail through `making.failPiece`.
 */
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { refill, releaseHold } from "../credits/credits";
import { failPiece } from "./making";

/**
 * How long a hold may stay open before the sweep calls its piece stuck.
 * The making action dies at Convex's 10 minutes, so past this nothing is
 * still working on it: a scheduled action runs at most once and never
 * retries.
 */
const STUCK_AFTER_MS = 15 * 60 * 1000;
// 100 a run and no reschedule: stuck pieces should be rare, and the
// next run takes the rest.
const BATCH = 100;

/**
 * Cron: every piece hold open past its deadline. A piece still waiting or
 * being made fails as `swept`, with its whole hold back; a hold left over
 * from a piece that's ready, failed or gone is released whole on its own.
 */
export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const stale = await ctx.db
			.query("credit_holds")
			.withIndex("by_kind_and_startedAt", (q) =>
				q.eq("kind", "piece").lt("startedAt", now - STUCK_AFTER_MS)
			)
			.take(BATCH);
		for (const hold of stale) {
			const pieceId = ctx.db.normalizeId("pieces", hold.subject);
			const piece = pieceId && (await ctx.db.get("pieces", pieceId));
			if (
				piece?.holdId === hold._id &&
				(piece.state === "waiting" || piece.state === "making")
			) {
				await failPiece(ctx, piece, "swept", now);
			} else {
				await refill(ctx, hold.emotionalProfileId, now);
				await releaseHold(ctx, hold, now);
			}
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Seven days after a piece failed (`making.fail` schedules it) or was
 * refused (`making.refuse`, #999): its row goes.
 */
export const expire = internalMutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		if (piece?.state === "failed" || piece?.state === "refused") {
			await ctx.db.delete("pieces", pieceId);
		}
		return null;
	},
	returns: v.null(),
});
