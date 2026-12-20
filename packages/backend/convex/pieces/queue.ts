import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";

/** How many pieces ElevenLabs makes at once for us (config). */
export const MAKING_SLOTS = 5;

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
