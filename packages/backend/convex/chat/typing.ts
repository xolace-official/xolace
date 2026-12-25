import { v } from "convex/values";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { serverNow } from "../lib/queryClock";
import {
	counterpartOf,
	type Membership,
	membershipOf,
} from "./core/conversations";
import { startTyping, typingUntil } from "./core/typing";
import { requireChat, requireMembership } from "./live";
import { composerOf } from "./policy";

/** Typing shows only where the person could send: not restricted, blocked, or in a chat that stopped. */
const canType = async (ctx: QueryCtx, membership: Membership, now: number) =>
	membership.conversation.kind !== "announcements" &&
	(await composerOf(ctx, membership, now)).state === "can_send";

/**
 * The caller is typing. The app calls it at most every 3 seconds while they do; sending
 * ends it, and otherwise it runs out. Where they can't write it does nothing, not refuse:
 * the composer already says why.
 */
export const set = mutation({
	args: { conversationId: v.id("chat_conversations") },
	handler: async (ctx, { conversationId }) => {
		const { membership } = await requireMembership(ctx, conversationId);
		const now = Date.now();
		if (await canType(ctx, membership, now)) {
			await startTyping(ctx, membership.member, now);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Whether the other person is typing. A query of its own, so a keystroke doesn't run the
 * thread, the list or the badge again. Nothing runs this one again as `until` passes: the
 * app hides it `leftMs` after a new `until` arrives, which holds on a phone whose clock is
 * wrong.
 */
export const get = query({
	args: { conversationId: v.id("chat_conversations") },
	handler: async (ctx, { conversationId }) => {
		const { profile } = await requireChat(ctx);
		const membership = await membershipOf(ctx, conversationId, profile._id);
		const them = membership && (await counterpartOf(ctx, membership));
		if (!them) {
			return null;
		}
		const now = serverNow();
		const until = await typingUntil(ctx, them, now);
		// Everything below reads far more, so only once there is something to show.
		const theirs =
			until && (await membershipOf(ctx, conversationId, them.profileId));
		return theirs &&
			(await canType(ctx, membership, now)) &&
			(await canType(ctx, theirs, now))
			? { leftMs: until - now, until }
			: null;
	},
	returns: v.union(
		v.null(),
		v.object({ leftMs: v.number(), until: v.number() })
	),
});
