/**
 * The minimum supported app version per store (required update). Staff set
 * it from admin (`admin/appVersion.ts`) once a release is live in that store;
 * an app below it shows "Update to continue" and nothing else until the
 * person updates. The usual cadence is every fifth minor (1.20, 1.25…), and
 * raising it is what lets `DEPRECATIONS.md` entries for older apps go.
 *
 * Read with no one signed in, since the app checks it before sign-in. It
 * holds two version strings and nothing about anyone.
 */

import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import type { AppPlatform } from "../lib/shared";

export const appPlatformValidator = v.union(
	v.literal("ios"),
	v.literal("android")
);

/** A platform's row, absent until staff first set a minimum for it. */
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
