import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import { CHAT_MESSAGE_MAX_CHARS, ERROR_CODES } from "../lib/shared";
import type { Membership } from "./core/conversations";
import { canSee } from "./core/timeline";

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const refuse = (code: string, message: string, more = {}) =>
	new ConvexError({ code, message, ...more });

/**
 * Counts a send against its author, its author here, and the conversation. A refusal
 * undoes the counts with the rest of the mutation, so only its log line is kept: who
 * and where for the moderators, never what they wrote.
 */
export async function countSend(
	ctx: MutationCtx,
	{
		authorProfileId,
		conversationId,
	}: {
		authorProfileId: Id<"emotional_profiles">;
		conversationId: Id<"chat_conversations">;
	}
): Promise<void> {
	for (const [limit, key] of [
		["chatSend", authorProfileId],
		["chatSendInConversation", `${conversationId}:${authorProfileId}`],
		["chatConversationSends", conversationId],
	] as const) {
		const { ok, retryAfter } = await rateLimiter.limit(ctx, limit, { key });
		if (!ok) {
			console.warn("[chat] send refused", {
				conversationId,
				limit,
				profileId: authorProfileId,
				retryAfter,
			});
			throw refuse(
				ERROR_CODES.rateLimited,
				"You're sending messages too fast.",
				{ retryAfter }
			);
		}
	}
}

/** More than `CHAT_MESSAGE_MAX_CHARS`, as a person counts them; stops counting once it is. */
function tooLong(text: string): boolean {
	let count = 0;
	for (const _ of characters.segment(text)) {
		count += 1;
		if (count > CHAT_MESSAGE_MAX_CHARS) {
			return true;
		}
	}
	return false;
}

/** A message says something, within the limit (never cut), and quotes only what its author sees. */
export async function requireShape(
	ctx: MutationCtx,
	membership: Membership,
	{ quoteOf, text }: { quoteOf?: Id<"chat_items">; text: string }
): Promise<void> {
	if (text.trim() === "") {
		throw refuse(ERROR_CODES.chatEmpty, "There's nothing in this message.");
	}
	if (tooLong(text)) {
		throw refuse(ERROR_CODES.chatTooLong, "This message is too long.");
	}
	if (quoteOf && !(await canSee(ctx, membership, quoteOf))) {
		throw refuse(
			ERROR_CODES.chatQuoteUnavailable,
			"The message you're replying to isn't available."
		);
	}
}
