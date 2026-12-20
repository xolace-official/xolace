import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { internalAction } from "../../_generated/server";
import { syncKey } from "../helpers/namespaceIndex";

export const LIBRARY_NAMESPACE = "library";

export const indexEntry = internalAction({
	args: { entryId: v.id("library_entries") },
	handler: async (ctx, { entryId }) => {
		const text = await ctx.runQuery(internal.library.embed.textForIndex, {
			entryId,
		});
		try {
			await syncKey(ctx, LIBRARY_NAMESPACE, entryId, text);
		} catch (e) {
			console.error("library index: embed failed", { entryId });
			throw e;
		}
		return null;
	},
	returns: v.null(),
});
