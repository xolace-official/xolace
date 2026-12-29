import { v } from "convex/values";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { serverNow } from "../lib/queryClock";
import {
	counterpartOf,
	type Membership,
	membershipOf,
} from "./core/conversations";
import { startTyping, typingUntil } from "./core/typing";
import { readerOf, requireMembership } from "./live";
import { composerOf } from "./policy";

/** Typing shows only where the person could send: not restricted, blocked, or in a chat that stopped. */
const canType = async (ctx: QueryCtx, membership: Membership, now: number) =>
	membership.conversation.kind !== "announcements" &&
	(await composerOf(ctx, membership, now)).state === "can_send";

/**
 * How long ago they may have typed: a phone that lost its connection tells once it is back.
 * A time still to come is a phone's clock, never a late one, so it shows.
 */
const LATE_MS = 3000;

/**
 * The caller typed, at `typedAt` by the server's clock as far as their phone can tell. The
 * app calls it at most every 3 seconds while they do. It ends with their message, once that
 * is let through, and otherwise runs out. Where they can't write it does nothing, not refuse:
 * the composer already says why. Answers the time, which corrects a phone whose clock is wrong.
 */
export const set = mutation({
	args: {
		conversationId: v.id("chat_conversations"),
		typedAt: v.number(),
	},
	handler: async (ctx, { conversationId, typedAt }) => {
		const { membership } = await requireMembership(ctx, conversationId);
		const now = Date.now();
		if (now - typedAt <= LATE_MS && (await canType(ctx, membership, now))) {
			await startTyping(ctx, membership.member, now);
		}
		return now;
	},
	returns: v.number(),
});

/**
 * Whether the other person is typing. A query of its own, so a keystroke doesn't run the
 * thread, the list or the badge again. Nothing runs this one again as `until` passes: the
 * app hides it 5 seconds after a new `until` arrives, which holds on a phone whose clock is
 * wrong. It answers only what is stored: anything that moved with the time it is asked at
 * would tell of whatever ran it again.
 */
export const get = query({
	args: { conversationId: v.id("chat_conversations") },
	handler: async (ctx, { conversationId }) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return null;
		}
		const { profile } = caller;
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
			? { until }
			: null;
	},
	returns: v.union(v.null(), v.object({ until: v.number() })),
});
