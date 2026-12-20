import { v } from "convex/values";
import { internalQuery } from "../_generated/server";

export const getFileUrl = internalQuery({
	args: { storageId: v.id("_storage") },
	handler: async (ctx, args) => await ctx.storage.getUrl(args.storageId),
	returns: v.union(v.string(), v.null()),
});
