import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { ERROR_CODES } from "../lib/shared";
import { announcementsReadBy } from "./core/announcements";
import { membershipOf, type Reading } from "./core/conversations";
import { isBanned } from "./moderation/restrictions";
import { askInChat, isWaiting } from "./moderation/returning";

/** The switch for Chat v1: the Convex env var `CHAT_V1_LIVE` (ADR 0019). */
export const chatLive = () => process.env.CHAT_V1_LIVE === "true";

type Caller = Awaited<ReturnType<typeof requireAuth>>;
/** Someone we know, whether they signed in or their phone spoke for them (`previewCredential.ts`). */
export type Person = Pick<Caller, "profile" | "user">;

const notLive = () =>
	new ConvexError({
		code: ERROR_CODES.chatNotLive,
		message: "Chat isn't open yet",
	});

/**
 * Whether chat is open to them, banned or not: not while the switch is off, nor on a new account
 * that may be of someone banned, until we know (`moderation/returning.ts`).
 */
export const isOpenTo = async (
	ctx: QueryCtx,
	{ profile }: Person
): Promise<boolean> => chatLive() && !(await isWaiting(ctx, profile._id));

/** Who is asking, banned or not. Refuses while chat isn't open to them. */
async function callerOf(ctx: QueryCtx): Promise<Caller> {
	if (!chatLive()) {
		throw notLive();
	}
	const caller = await requireAuth(ctx);
	if (!(await isOpenTo(ctx, caller))) {
		throw notLive();
	}
	return caller;
}

/**
 * The way into every Chat v1 query but `status`. Null for someone banned: chat is gone from their
 * account, so each says that there is nothing, and `status` says why. A query that refused would
 * take the screen down with it.
 */
export async function readerOf(ctx: QueryCtx): Promise<Caller | null> {
	const caller = await callerOf(ctx);
	return (await isBanned(ctx, caller.profile._id)) ? null : caller;
}

/** For what keeps someone safe, or takes back what they said: a ban doesn't stop it. */
export interface Allowing {
	banned?: boolean;
}

/**
 * The way into every Chat v1 mutation: refuses while the switch is off and whoever is banned, then
 * says who is asking. `clerkUserId` is who a phone made this call as: what waited there for a
 * connection goes out under whoever's token the phone's client has by then, and must never count
 * as that person's.
 */
export async function requireChat(
	ctx: QueryCtx | MutationCtx,
	clerkUserId?: string,
	allowing: Allowing = {}
) {
	const caller = await callerOf(ctx);
	if (clerkUserId !== undefined && clerkUserId !== caller.identity.subject) {
		throw new ConvexError({
			code: ERROR_CODES.chatWrongAccount,
			message: "Someone else is signed in",
		});
	}
	await admit(ctx, caller, allowing);
	return caller;
}

async function admit(
	ctx: QueryCtx | MutationCtx,
	{ profile, user }: Person,
	allowing: Allowing
): Promise<void> {
	if (!allowing.banned && (await isBanned(ctx, profile._id))) {
		throw new ConvexError({
			code: ERROR_CODES.chatBanned,
			message: "Chat is no longer available on your account.",
		});
	}
	// Anything they do in chat, though not what they read: they may have added a sign-in since.
	if ("scheduler" in ctx) {
		await askInChat(ctx, user);
	}
}

/** `requireChat`, for someone whose phone spoke for them. */
export async function requireChatFor(
	ctx: MutationCtx,
	person: Person
): Promise<void> {
	if (!(await isOpenTo(ctx, person))) {
		throw notLive();
	}
	await admit(ctx, person, {});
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
	clerkUserId?: string,
	allowing?: Allowing
) {
	const { profile, user } = await requireChat(ctx, clerkUserId, allowing);
	const membership = await membershipOf(ctx, conversationId, profile._id);
	if (!membership) {
		throw chatNotFound();
	}
	return { membership, profile, user };
}

/**
 * `readerOf`, for one conversation the caller may read: one they are in, or the announcements,
 * which are everyone's. Null for someone banned. Only for reading: whatever writes asks `requireMembership`, so it answers
 * for the announcements as for a conversation that isn't there. Reading them moves on
 * (`reads.markRead`) and reacting to them (`messages.react`) ask for themselves.
 */
export async function requireReading(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Reading | null> {
	const caller = await readerOf(ctx);
	if (!caller) {
		return null;
	}
	const { profile } = caller;
	const reading =
		(await membershipOf(ctx, conversationId, profile._id)) ??
		(await announcementsReadBy(ctx, conversationId, profile._id));
	if (!reading) {
		throw chatNotFound();
	}
	return reading;
}
