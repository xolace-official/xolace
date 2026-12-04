/**
 * The queue for ElevenLabs' music slots (#1002): every maker's pieces share
 * them. A piece past the slots waits ("Waiting to start") with its credits
 * held from the tap, and starts, oldest first, as soon as a slot frees.
 * Generate fills a free slot; settling, failing or refusing a piece frees
 * one and fills it.
 */
import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";

/** How many pieces ElevenLabs makes at once for us (config, #982). */
export const MAKING_SLOTS = 5;

/**
 * Starts the oldest waiting pieces in whatever slots are free: each turns
 * `making` and its making is scheduled.
 */
export async function startNext(ctx: MutationCtx, now: number) {
	const making = await ctx.db
		.query("pieces")
		.withIndex("by_state_and_makingAt", (q) => q.eq("state", "making"))
		.take(MAKING_SLOTS);
	const free = MAKING_SLOTS - making.length;
	if (free <= 0) {
		return;
	}
	const next = await ctx.db
		.query("pieces")
		.withIndex("by_state_and_requestedAt", (q) => q.eq("state", "waiting"))
		.take(free);
	for (const piece of next) {
		await ctx.db.patch("pieces", piece._id, {
			makingAt: now,
			state: "making",
		});
		await ctx.scheduler.runAfter(0, internal.pieces.making.make, {
			pieceId: piece._id,
		});
	}
}
