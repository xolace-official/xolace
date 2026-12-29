import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { preferencesRow, requirePreferencesRow } from "../preferences/row";
import { hasStreamChat } from "../xolacers/read";
import { readerOf, requireChat } from "./live";
import { tellsReads } from "./receipts";

/** The caller's own chat settings, kept on the account so they hold on a new phone. */
export const get = query({
	args: {},
	handler: async (ctx) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return { readReceipts: true };
		}
		const { profile } = caller;
		return { readReceipts: await tellsReads(ctx, profile._id) };
	},
	returns: v.object({ readReceipts: v.boolean() }),
});

/** Off hides receipts both ways, in every chat (`receipts.ts`). */
export const setReadReceipts = mutation({
	args: { on: v.boolean() },
	handler: async (ctx, { on }) => {
		const { profile } = await requireChat(ctx);
		const { _id, chat } = await requirePreferencesRow(ctx, profile._id);
		const turnedOn = on && chat?.readReceipts === false;
		await ctx.db.patch("preferences", _id, {
			chat: {
				...chat,
				readReceipts: on,
				...(turnedOn && { readReceiptsSince: Date.now() }),
			},
		});
		return null;
	},
	returns: v.null(),
});

/** The one-time intro: whether they have been through it, and what it can truthfully say. */
export const intro = query({
	args: {},
	handler: async (ctx) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return { hadOldChats: false, seen: true };
		}
		const { profile } = caller;
		const preferences = await preferencesRow(ctx, profile._id);
		return {
			hadOldChats: await hasStreamChat(ctx, profile._id),
			seen: preferences?.chat?.introSeenAt !== undefined,
		};
	},
	returns: v.object({ hadOldChats: v.boolean(), seen: v.boolean() }),
});

/** They went on from the intro, so none of their phones shows it by itself again. */
export const introSeen = mutation({
	args: { clerkUserId: v.string() },
	handler: async (ctx, { clerkUserId }) => {
		const { profile } = await requireChat(ctx, clerkUserId);
		const { _id, chat } = await requirePreferencesRow(ctx, profile._id);
		if (chat?.introSeenAt === undefined) {
			await ctx.db.patch("preferences", _id, {
				chat: { ...chat, introSeenAt: Date.now() },
			});
		}
		return null;
	},
	returns: v.null(),
});
