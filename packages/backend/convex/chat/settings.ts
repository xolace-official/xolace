import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requirePreferencesRow } from "../preferences/row";
import { requireChat } from "./live";
import { tellsReads } from "./receipts";

/** The caller's own chat settings, kept on the account so they hold on a new phone. */
export const get = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireChat(ctx);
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
