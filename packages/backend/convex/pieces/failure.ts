/**
 * When a piece fails (#998): its card stays with the maker's words until
 * they dismiss it, reuse the words or 7 days pass, and nothing of it is
 * charged. The making action fails a piece through `making.fail`; this
 * module fails the pieces nothing is still making, and clears failed cards.
 * Both fail through `making.failWithoutStarting`.
 */
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { PROVIDER_DEADLINE_MS } from "../ai/pieces/provider";
import { refill, releaseHold } from "../credits/credits";
import { forgetOnTwig } from "./kindling";
import { failWithoutStarting } from "./making";
import { startNext } from "./queue";

/** Storing a few MB of MP3 and settling takes seconds; this is slack. */
const STORE_GRACE_MS = 90 * 1000;
/**
 * How long a piece may be making before the sweep calls it stuck (#1002):
 * 6 minutes, from when its making began (`making.begin`), or from when the
 * queue started it if its action never got that far. ElevenLabs has
 * answered or timed out by `PROVIDER_DEADLINE_MS` after the making began,
 * so a piece still making past this has an action that died (a scheduled
 * action runs at most once and never retries) or a store that hung, and
 * `making.settle` drops what a hung one brings late. Until then it keeps its credits held and one of the
 * `MAKING_SLOTS`, so this stays close to the longest a live action takes.
 */
const STUCK_AFTER_MS = PROVIDER_DEADLINE_MS + STORE_GRACE_MS;
/**
 * How long a piece may wait in the queue (#1002). Slots free in seconds,
 * so an hour's wait means the queue itself is stuck.
 */
const WAITING_AFTER_MS = 60 * 60 * 1000;
/**
 * No piece's hold is open longer than its wait and its making, unless its
 * making began late (`making.begin`): the hold of a piece still waiting or
 * being made is left to that piece's own deadline.
 */
const HELD_AFTER_MS = WAITING_AFTER_MS + STUCK_AFTER_MS;
// 100 a run and no reschedule: stuck pieces should be rare, and the
// next run takes the rest.
const BATCH = 100;

/**
 * Cron: a piece making past its deadline, or waiting past its own, fails as
 * `swept` with its whole hold back; a piece hold open longer than any piece
 * should need is released whole, unless its piece is still waiting or being
 * made inside its own deadline (otherwise the piece is ready, failed or
 * gone). Then,
 * once, any free slot is filled, so a queue nothing woke still moves; none
 * is filled mid-run, so a piece just started is never failed from the
 * waiting list read before it.
 */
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
			// Past their deadlines, the two lists above have failed these.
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

/**
 * Seven days after a piece failed (`making.fail` schedules it) or was
 * refused (`making.refuse`, #999): its row goes.
 */
export const expire = internalMutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		if (piece?.state === "failed" || piece?.state === "refused") {
			// Its Kindling twig offers again (#1010).
			await forgetOnTwig(ctx, piece);
			await ctx.db.delete("pieces", pieceId);
		}
		return null;
	},
	returns: v.null(),
});
