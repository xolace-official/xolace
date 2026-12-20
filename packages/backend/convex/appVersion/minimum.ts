import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import type { AppPlatform } from "../lib/shared";

export const appPlatformValidator = v.union(
	v.literal("ios"),
	v.literal("android")
);

export function minimumRow(
	ctx: QueryCtx,
	platform: AppPlatform
): Promise<Doc<"app_version_minimums"> | null> {
	return ctx.db
		.query("app_version_minimums")
		.withIndex("by_platform", (q) => q.eq("platform", platform))
		.unique();
}

const minimumValidator = v.union(v.string(), v.null());

/**
 * Each store's minimum supported version, or null where none is set. The
 * app compares its own installed version against its platform's.
 */
export const get = query({
	args: {},
	handler: async (ctx) => {
		const [ios, android] = await Promise.all([
			minimumRow(ctx, "ios"),
			minimumRow(ctx, "android"),
		]);
		return {
			android: android?.minimum ?? null,
			ios: ios?.minimum ?? null,
		};
	},
	returns: v.object({ android: minimumValidator, ios: minimumValidator }),
});
