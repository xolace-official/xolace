/**
 * Staff's minimum supported app version per store (required update): read
 * with who set it last and when, and set or cleared. What the app does with
 * it is `appVersion/minimum.ts`.
 */

import { ConvexError, v } from "convex/values";
import { appPlatformValidator, minimumRow } from "../appVersion/minimum";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { type AppPlatform, isAppVersion } from "../lib/shared";

const setting = v.object({
	minimum: v.union(v.string(), v.null()),
	updatedAt: v.optional(v.number()),
	/** The admin's Clerk user id, from their token. */
	updatedBy: v.optional(v.string()),
});

/** Each store's minimum, null where none holds, with who set it and when. */
export const get = adminQuery({
	args: {},
	handler: async (ctx) => {
		const read = async (platform: AppPlatform) => {
			const row = await minimumRow(ctx, platform);
			return row
				? {
						minimum: row.minimum,
						updatedAt: row.updatedAt,
						updatedBy: row.updatedBy,
					}
				: { minimum: null };
		};
		const [ios, android] = await Promise.all([read("ios"), read("android")]);
		return { android, ios };
	},
	returns: v.object({ android: setting, ios: setting }),
});

/**
 * Sets a store's minimum (`1.20.0`, `1.20` or `1`), or clears it with null.
 * Every app below it on that platform blocks on its next launch, so set it
 * only once that version is live in the store.
 */
export const setMinimum = adminMutation({
	args: {
		minimum: v.union(v.string(), v.null()),
		platform: appPlatformValidator,
	},
	handler: async (ctx, { minimum, platform }) => {
		const value = minimum === null ? null : minimum.trim();
		if (value !== null && !isAppVersion(value)) {
			throw new ConvexError({
				code: "invalid_args",
				message: "Set the version as numbers and dots, like 1.20.0",
			});
		}
		const fields = {
			minimum: value,
			platform,
			updatedAt: Date.now(),
			updatedBy: ctx.identity.subject,
		};
		const row = await minimumRow(ctx, platform);
		if (row) {
			await ctx.db.replace("app_version_minimums", row._id, fields);
		} else {
			await ctx.db.insert("app_version_minimums", fields);
		}
		return null;
	},
	returns: v.null(),
});
