import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { PROVIDER_DEADLINE_MS } from "../ai/pieces/provider";
import { refill, releaseHold } from "../credits/credits";
import { forgetOnTwig } from "./kindling";
import { failWithoutStarting } from "./making";
import { startNext } from "./queue";

const STORE_GRACE_MS = 90 * 1000;
/** A scheduled Convex action runs at most once and never retries. */
const STUCK_AFTER_MS = PROVIDER_DEADLINE_MS + STORE_GRACE_MS;
const WAITING_AFTER_MS = 60 * 60 * 1000;
const HELD_AFTER_MS = WAITING_AFTER_MS + STUCK_AFTER_MS;
const BATCH = 100;

export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const making = await ctx.db
			.query("pieces")
			.withIndex("by_state_and_makingAt", (q) =>
				q.eq("state", "making").lt("makingAt", now - STUCK_AFTER_MS)
			)
			.take(BATCH);
		const waiting = await ctx.db
			.query("pieces")
			.withIndex("by_state_and_requestedAt", (q) =>
				q.eq("state", "waiting").lt("requestedAt", now - WAITING_AFTER_MS)
			)
			.take(BATCH);
		for (const piece of [...making, ...waiting]) {
			await failWithoutStarting(ctx, piece, "swept", now);
		}
		const stale = await ctx.db
			.query("credit_holds")
			.withIndex("by_kind_and_startedAt", (q) =>
				q.eq("kind", "piece").lt("startedAt", now - HELD_AFTER_MS)
			)
			.take(BATCH);
		for (const hold of stale) {
			const pieceId = ctx.db.normalizeId("pieces", hold.subject);
			const piece = pieceId && (await ctx.db.get("pieces", pieceId));
			const live =
				piece?.holdId === hold._id &&
				(piece.state === "waiting" || piece.state === "making");
			if (!live) {
				await refill(ctx, hold.emotionalProfileId, now);
				await releaseHold(ctx, hold, now);
			}
		}
		await startNext(ctx, now);
		return null;
	},
	returns: v.null(),
});

export const expire = internalMutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		if (piece?.state === "failed" || piece?.state === "refused") {
			await forgetOnTwig(ctx, piece);
			await ctx.db.delete("pieces", pieceId);
		}
		return null;
	},
	returns: v.null(),
});
