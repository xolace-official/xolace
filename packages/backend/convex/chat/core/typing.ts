import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/**
 * Who is typing: one small row a person a conversation, apart from every other table, so a
 * keystroke runs no query again but the one that shows it (`chat/typing.ts`).
 */

type Typist = Pick<Doc<"chat_members">, "conversationId" | "profileId">;

/** How long typing shows after it was last written. */
const TYPING_MS = 5000;
/**
 * The app writes every 3 seconds. A write sooner than this after the last changes nothing:
 * under 3 seconds, so one that the network brings a little early still counts.
 */
const REWRITE_AFTER_MS = 2000;

const rowOf = (ctx: QueryCtx, { conversationId, profileId }: Typist) =>
	ctx.db
		.query("chat_typing")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();

export async function startTyping(
	ctx: MutationCtx,
	{ conversationId, profileId }: Typist,
	now: number
): Promise<void> {
	const until = now + TYPING_MS;
	const row = await rowOf(ctx, { conversationId, profileId });
	if (!row) {
		await ctx.db.insert("chat_typing", { conversationId, profileId, until });
	} else if (until - row.until >= REWRITE_AFTER_MS) {
		await ctx.db.patch("chat_typing", row._id, { until });
	}
}

/** In the mutation that writes their message, so typing stops as it is sent, held or not. */
export async function stopTyping(ctx: MutationCtx, who: Typist): Promise<void> {
	const row = await rowOf(ctx, who);
	if (row) {
		await ctx.db.delete("chat_typing", row._id);
	}
}

/** When their typing stops showing, or null once it has. */
export async function typingUntil(
	ctx: QueryCtx,
	who: Typist,
	now: number
): Promise<number | null> {
	const row = await rowOf(ctx, who);
	return row && row.until > now ? row.until : null;
}
