import type { MutationCtx, QueryCtx } from "../../_generated/server";

/** When Chat v1 first went on. Null until the cron has written it (`chat/cutover.ts`). */
export const flippedAt = async (ctx: QueryCtx): Promise<number | null> =>
	(await ctx.db.query("chat_cutover").first())?.flippedAt ?? null;

/** Written the first time only: off and on again, it is still when these chats began. */
export async function recordFlip(ctx: MutationCtx, now: number): Promise<void> {
	if ((await flippedAt(ctx)) === null) {
		await ctx.db.insert("chat_cutover", { flippedAt: now });
	}
}
