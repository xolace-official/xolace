import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { ERROR_CODES } from "../lib/shared";
import { announcementsReadBy } from "./core/announcements";
import { membershipOf, type Reading } from "./core/conversations";

/** The switch for Chat v1: the Convex env var `CHAT_V1_LIVE` (ADR 0019). */
export const chatLive = () => process.env.CHAT_V1_LIVE === "true";

/**
 * The way into every Chat v1 function but `status`: refuses while the switch is
 * off, then says who is asking. `clerkUserId` is who a phone made this call as: what waited
 * there for a connection goes out under whoever's token the phone's client has by then, and
 * must never count as that person's.
 */
export async function requireChat(
	ctx: QueryCtx | MutationCtx,
	clerkUserId?: string
) {
	if (!chatLive()) {
		throw new ConvexError({
			code: ERROR_CODES.chatNotLive,
			message: "Chat isn't open yet",
		});
	}
	const caller = await requireAuth(ctx);
	if (clerkUserId !== undefined && clerkUserId !== caller.identity.subject) {
		throw new ConvexError({
			code: ERROR_CODES.chatWrongAccount,
			message: "Someone else is signed in",
		});
	}
	return caller;
}

/** One that isn't there, or isn't the caller's. */
export const chatNotFound = () =>
	new ConvexError({
		code: ERROR_CODES.chatNotFound,
		message: "Conversation not found",
	});

/** One that isn't there, or that the caller can't do this to: they read the same. */
export const messageUnavailable = () =>
	new ConvexError({
		code: ERROR_CODES.chatMessageUnavailable,
		message: "This message isn't available.",
	});

/** One deleted so long ago that its words aren't held. */
export const messageNotHeld = () =>
	new ConvexError({
		code: ERROR_CODES.chatNotReportable,
		message: "This message can't be reported any more.",
	});

/** `requireChat`, for one conversation the caller is in. */
export async function requireMembership(
	ctx: QueryCtx | MutationCtx,
	conversationId: Id<"chat_conversations">,
	clerkUserId?: string
) {
	const { profile, user } = await requireChat(ctx, clerkUserId);
	const membership = await membershipOf(ctx, conversationId, profile._id);
	if (!membership) {
		throw chatNotFound();
	}
	return { membership, profile, user };
}

/**
 * `requireChat`, for one conversation the caller may read: one they are in, or the announcements,
 * which are everyone's. Only for reading: whatever writes asks `requireMembership`, so it answers
 * for the announcements as for a conversation that isn't there. Reading them moves on
 * (`reads.markRead`) and reacting to them (`messages.react`) ask for themselves.
 */
export async function requireReading(
	ctx: QueryCtx | MutationCtx,
	conversationId: Id<"chat_conversations">
): Promise<Reading> {
	const { profile } = await requireChat(ctx);
	const reading =
		(await membershipOf(ctx, conversationId, profile._id)) ??
		(await announcementsReadBy(ctx, conversationId, profile._id));
	if (!reading) {
		throw chatNotFound();
	}
	return reading;
}
