import { ConvexError, type Infer, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { ERROR_CODES } from "../lib/shared";
import { blockedOnStream } from "../xolacers/read";
import { blockedWithin } from "./core/blocks";
import type { Membership } from "./core/conversations";
import { isLocked } from "./core/lock";
import { sanctionOn } from "./moderation/restrictions";

/**
 * What stops someone sending, in Xolace's words, which a build shows for a state it
 * doesn't know. The states are the codes `send` refuses with.
 */
export const STOPPED = {
	[ERROR_CODES.chatBanned]: "Chat is no longer available on your account.",
	[ERROR_CODES.chatBlocked]: "This chat has ended.",
	[ERROR_CODES.chatEnded]: "This chat has ended.",
	[ERROR_CODES.chatLocked]: "Xolace has stopped messages in this chat.",
	[ERROR_CODES.chatReadOnly]: "You can read here, but not write.",
	[ERROR_CODES.chatResting]: "This chat is resting.",
	[ERROR_CODES.chatRestricted]: "You can't send messages right now.",
} as const;
type Stopped = keyof typeof STOPPED;

/** The composer (plan §2.4), worked out on each read and never stored. */
export const composerValidator = v.object({
	state: v.union(
		v.literal("can_send"),
		v.literal(ERROR_CODES.chatBanned),
		v.literal(ERROR_CODES.chatBlocked),
		v.literal(ERROR_CODES.chatEnded),
		v.literal(ERROR_CODES.chatLocked),
		v.literal(ERROR_CODES.chatReadOnly),
		v.literal(ERROR_CODES.chatResting),
		v.literal(ERROR_CODES.chatRestricted)
	),
	/** Absent while they can send. */
	text: v.optional(v.string()),
	/** When a restriction ends. */
	until: v.optional(v.number()),
});
type Composer = Infer<typeof composerValidator>;

const stopped = (state: Stopped): Composer => ({ state, text: STOPPED[state] });

/** For whoever only reads: what stops them from sending elsewhere is no news here. */
export const readOnly = () => stopped(ERROR_CODES.chatReadOnly);

/** The conversation's own gate, once nothing stops the person themself and it hasn't ended. */
function gateOf({ conversation, member }: Membership): Composer {
	// Before resting: picking a locked one back up would let nobody write.
	if (conversation.lock) {
		return stopped(ERROR_CODES.chatLocked);
	}
	if (conversation.status === "resting") {
		return stopped(ERROR_CODES.chatResting);
	}
	const open =
		conversation.status === "open" &&
		conversation.postingPolicy === "members" &&
		member.access === "read_write";
	return open ? { state: "can_send" } : readOnly();
}

/** What Xolace stops this person themself with, in any chat. */
async function sanctioned(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<Composer | null> {
	const sanction = await sanctionOn(ctx, profileId, now);
	if (sanction?.kind === "ban") {
		return stopped(ERROR_CODES.chatBanned);
	}
	return (
		sanction && {
			...stopped(ERROR_CODES.chatRestricted),
			until: sanction.until,
		}
	);
}

/** Where the conversation stands, for the two in it. */
export const standingOf = async (
	ctx: QueryCtx,
	{ _id, status }: Membership["conversation"]
): Promise<Membership["conversation"]["status"]> =>
	status !== "closed" && (await blockedOnStream(ctx, _id)) ? "closed" : status;

/** Whether it ended, or a block did that. To the two in it both read the same. */
export const isOver = async (
	ctx: QueryCtx,
	membership: Membership
): Promise<boolean> =>
	(await standingOf(ctx, membership.conversation)) === "closed" ||
	(await blockedWithin(ctx, membership));

export async function composerOf(
	ctx: QueryCtx,
	membership: Membership,
	now: number
): Promise<Composer> {
	const sanction = await sanctioned(ctx, membership.member.profileId, now);
	if (sanction) {
		return sanction;
	}
	// A block ends the chat, and one that ended says only that: `blocked` would tell of the block.
	if ((await standingOf(ctx, membership.conversation)) === "closed") {
		return stopped(ERROR_CODES.chatEnded);
	}
	return (await blockedWithin(ctx, membership))
		? stopped(ERROR_CODES.chatBlocked)
		: gateOf(membership);
}

function refuseUnlessCanSend({ state, text, until }: Composer) {
	if (state !== "can_send") {
		throw new ConvexError({
			code: state,
			message: text ?? "",
			...(until !== undefined && { until }),
		});
	}
}

/** Refuses a send with the composer state's own code. */
export async function requireCanSend(
	ctx: QueryCtx,
	membership: Membership,
	now: number
): Promise<void> {
	refuseUnlessCanSend(await composerOf(ctx, membership, now));
}

/**
 * For picking a chat back up: false when they can write there already. Refuses with the composer
 * state's own code whatever a pick-up wouldn't change.
 */
export async function requireResting(
	ctx: QueryCtx,
	membership: Membership,
	now: number
): Promise<boolean> {
	const composer = await composerOf(ctx, membership, now);
	if (composer.state === ERROR_CODES.chatResting) {
		return true;
	}
	refuseUnlessCanSend(composer);
	return false;
}

/**
 * Whether they may react to what Xolace tells everyone. Nobody can send there, so it goes by what
 * stops them everywhere: a lock or a block is about the one chat it is on.
 */
export const canReactToAnnouncements = async (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> => (await sanctioned(ctx, profileId, now)) === null;

/** Refuses to open again a chat that staff have locked: nobody could write there. */
export async function requireUnlocked(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations"> | undefined
): Promise<void> {
	if (conversationId && (await isLocked(ctx, conversationId))) {
		refuseUnlessCanSend(stopped(ERROR_CODES.chatLocked));
	}
}

/** Refuses someone Xolace stopped from sending in any chat. */
export async function requireNoSanction(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<void> {
	const sanction = await sanctioned(ctx, profileId, now);
	if (sanction) {
		refuseUnlessCanSend(sanction);
	}
}
