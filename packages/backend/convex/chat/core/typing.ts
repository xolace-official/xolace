import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/**
 * Who is typing: one small row a person a conversation, apart from every other table, so a
 * keystroke runs no query again but the one that shows it (`chat/typing.ts`).
 */

type Typist = Pick<Doc<"chat_members">, "conversationId" | "profileId">;

/** How long typing shows after it was last written, which is always this long before `until`. */
const TYPING_MS = 5000;

/**
 * The app tells every 3 seconds. One that tells sooner writes nothing, so nothing it sends
 * can run the other person's query again more than once a second.
 */
const WRITE_EVERY_MS = 1000;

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
	if (row && until - row.until < WRITE_EVERY_MS) {
		return;
	}
	if (row) {
		await ctx.db.patch("chat_typing", row._id, { until });
	} else {
		await ctx.db.insert("chat_typing", { conversationId, profileId, until });
	}
}

/**
 * In the mutation that lets their message through, never the one that sends it: typing that
 * stopped with no message after it would tell the other person that one is held or blocked.
 * What they typed since they sent it, at `sentAt`, goes on showing.
 */
export async function endTypingOf(
	ctx: MutationCtx,
	who: Typist,
	sentAt: number
): Promise<void> {
	const row = await rowOf(ctx, who);
	if (row && row.until - TYPING_MS <= sentAt) {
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
