import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { archiveFor, unarchiveFor } from "./core/archive";
import { membershipOf } from "./core/conversations";
import { muteFor, ownStateOf } from "./core/unread";
import { readerOf, requireMembership } from "./live";

const HOUR_MS = 3_600_000;
const MUTE_MS = {
	eight_hours: 8 * HOUR_MS,
	hour: HOUR_MS,
	week: 7 * 24 * HOUR_MS,
};

/**
 * What someone does with a chat in their own list. Nobody else in it is told, and nothing they
 * can ask for changes (`heldSend.test.ts`).
 */

const args = {
	/** Who does it, by the phone (`requireMembership`). */
	clerkUserId: v.optional(v.string()),
	conversationId: v.id("chat_conversations"),
};

/**
 * What the open chat's menu goes by. Apart from `reads.thread`, which would run again each time
 * they read. Null when the chat isn't theirs to open.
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
		if (!membership) {
			return null;
		}
		const { archived, mute: muted } = await ownStateOf(ctx, membership);
		return { archived, mute: muted };
	},
	returns: v.union(
		v.null(),
		v.object({
			archived: v.boolean(),
			/** As on an inbox row: the phone's clock says whether it has run out. */
			mute: v.optional(v.object({ until: v.optional(v.number()) })),
		})
	),
});

/**
 * Until someone else's message is released, or they take it back out. One that came as they
 * archived it, and that they never saw, leaves it in their list.
 */
export const archive = mutation({
	args: {
		...args,
		/**
		 * The last item of someone else's that the phone showed, as `readThrough` says it. Null
		 * when nothing was unread there.
		 */
		seenItemId: v.optional(v.union(v.id("chat_items"), v.null())),
	},
	handler: async (ctx, { clerkUserId, conversationId, seenItemId }) => {
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		await archiveFor(ctx, membership, { now: Date.now(), seenItemId });
		return null;
	},
	returns: v.null(),
});

export const unarchive = mutation({
	args,
	handler: async (ctx, { clerkUserId, conversationId }) => {
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		await unarchiveFor(ctx, membership);
		return null;
	},
	returns: v.null(),
});

/**
 * For this long from now, by this clock: a phone's may be wrong. `always` is until they turn it
 * back on, and null turns it back on.
 */
export const mute = mutation({
	args: {
		...args,
		duration: v.union(
			v.literal("hour"),
			v.literal("eight_hours"),
			v.literal("week"),
			v.literal("always"),
			v.null()
		),
	},
	handler: async (ctx, { clerkUserId, conversationId, duration }) => {
		const { membership } = await requireMembership(
			ctx,
			conversationId,
			clerkUserId
		);
		const until =
			duration === null || duration === "always"
				? undefined
				: Date.now() + MUTE_MS[duration];
		await muteFor(ctx, membership, duration === null ? undefined : { until });
		return null;
	},
	returns: v.null(),
});
