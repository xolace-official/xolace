import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { requireSignedIn } from "../lib/auth";

export function assertE2EEnabled() {
	if (process.env.E2E_ENABLED !== "1") {
		throw new Error("E2E reset is disabled on this deployment");
	}
}

export const detachedToken = (userId: string, now: number) =>
	`e2e-reset:${userId}:${now}`;

/**
 * Detach the caller's account from their sign-in and mark it deleted. The
 * account-deletion cron then purges its data as for any deletion, and the next
 * `getOrCreate` for the same identity creates a fresh account. A caller with
 * no account is a no-op.
 */
export const resetMe = mutation({
	args: {},
	handler: async (ctx) => {
		assertE2EEnabled();
		const identity = await requireSignedIn(ctx);
		const user = await ctx.db
			.query("users")
			.withIndex("by_token", (q) =>
				q.eq("tokenIdentifier", identity.tokenIdentifier)
			)
			.unique();
		if (!user) {
			return { reset: false };
		}
		const now = Date.now();
		await ctx.db.patch("users", user._id, {
			accountStatus: "deleted",
			deletionRequestedAt: now,
			tokenIdentifier: detachedToken(user._id, now),
			updatedAt: now,
		});
		return { reset: true };
	},
	returns: v.object({ reset: v.boolean() }),
});
