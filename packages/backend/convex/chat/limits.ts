import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import {
	CHAT_EDIT_WINDOW_MS,
	CHAT_MESSAGE_MAX_CHARS,
	CHAT_REPORT_TEXT_MAX_CHARS,
	type ChatReportReason,
	ERROR_CODES,
	hasVisibleText,
} from "../lib/shared";
import type { Membership } from "./core/conversations";
import { originalFor } from "./core/quotes";

/**
 * The most, on average over a text: 4,000 family emoji fit. A few emoji are longer (a kiss
 * with skin tones is 35, England's flag 28), so 4,000 of those don't. One character can
 * carry any number of accents, so counting characters alone would let through a message
 * that fills a page's reads.
 */
const BYTES_A_CHARACTER = 25;
/** Room for any id an app makes: a UUID is 36. */
export const CLIENT_ID_MAX_CHARS = 100;
const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const refuse = (code: string, message: string, more = {}) =>
	new ConvexError({ code, message, ...more });

/**
 * Counts a send against its author, and its author here: never against anyone else. A refusal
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

/** Counts a reaction against the person reacting, and nobody else. */
export async function countReaction(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const { ok, retryAfter } = await rateLimiter.limit(ctx, "chatReact", {
		key: profileId,
	});
	if (!ok) {
		throw refuse(ERROR_CODES.rateLimited, "You're reacting too fast.", {
			retryAfter,
		});
	}
}

/** Counts a report against whoever makes it. */
export async function countReport(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const { ok, retryAfter } = await rateLimiter.limit(ctx, "chatReport", {
		key: profileId,
	});
	if (!ok) {
		throw refuse(ERROR_CODES.rateLimited, "You've sent a lot of reports.", {
			retryAfter,
		});
	}
}

/** Counts a worry about someone's safety, which nothing refuses. False past the limit. */
export async function countWorry(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	return (await rateLimiter.limit(ctx, "chatWorry", { key: profileId })).ok;
}

/** What they wrote of a reason that needs saying, within the limit. None with any other. */
export function reportText({
	otherText = "",
	reason,
}: {
	otherText?: string;
	reason: ChatReportReason;
}): string | undefined {
	if (reason !== "something_else") {
		return;
	}
	if (!hasVisibleText(otherText)) {
		throw refuse(ERROR_CODES.chatEmpty, "Say what happened.");
	}
	if (isLongerThan(CHAT_REPORT_TEXT_MAX_CHARS, otherText)) {
		throw refuse(ERROR_CODES.chatTooLong, "This is too long.");
	}
	return otherText;
}

/** From when the others got it: how long the check held it isn't counted. */
export function requireInTime(
	{ releasedAt = 0 }: Doc<"chat_items">,
	now: number
): void {
	if (now - releasedAt >= CHAT_EDIT_WINDOW_MS) {
		throw refuse(
			ERROR_CODES.chatEditTooLate,
			"A message can only be edited for 15 minutes."
		);
	}
}

/** One whole emoji as phones draw it: with its skin tone, a flag, a family or a keycap too. */
// biome-ignore lint/complexity/useRegexLiterals: the admin app also compiles this file, for a JavaScript that has no `v` flag.
const ONE_EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");

export function requireOneEmoji(emoji: string): void {
	if (!ONE_EMOJI.test(emoji)) {
		throw refuse(ERROR_CODES.chatNotAnEmoji, "A reaction is one emoji.");
	}
}

/** Not a refusal the app explains: its keys are short, so a long one is a bug or an abuse. */
export function requireShortKey(clientId: string): void {
	if (clientId.length > CLIENT_ID_MAX_CHARS) {
		throw new Error("clientId is too long");
	}
}

/** Too many bytes, or characters as a person counts them; stops counting once it is. */
export function isLongerThan(max: number, text: string): boolean {
	if (new TextEncoder().encode(text).length > max * BYTES_A_CHARACTER) {
		return true;
	}
	let count = 0;
	for (const _ of characters.segment(text)) {
		count += 1;
		if (count > max) {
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
	if (!hasVisibleText(text)) {
		throw refuse(ERROR_CODES.chatEmpty, "There's nothing in this message.");
	}
	if (isLongerThan(CHAT_MESSAGE_MAX_CHARS, text)) {
		throw refuse(ERROR_CODES.chatTooLong, "This message is too long.");
	}
	if (quoteOf && !(await originalFor(ctx, membership, quoteOf))) {
		throw refuse(
			ERROR_CODES.chatQuoteUnavailable,
			"The message you're replying to isn't available."
		);
	}
}
