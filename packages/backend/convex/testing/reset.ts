/**
 * E2E-only account reset (docs/testing/mobile-e2e.md). The mobile test sign-in
 * (`xolace://e2e-sign-in?reset=1`) calls `resetMe` between signing in and
 * `users.getOrCreate`, so each run starts as a brand-new user on the same Clerk
 * test address.
 *
 * Inert unless `E2E_ENABLED=1` is set on the deployment: the dedicated E2E
 * deployment, or your own worktree's dev deployment. Never on prod or staging.
 */

import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { requireSignedIn } from "../lib/auth";

export function assertE2EEnabled() {
	if (process.env.E2E_ENABLED !== "1") {
		throw new Error("E2E reset is disabled on this deployment");
	}
}

/**
 * A token no sign-in can produce, and one with no `user_` subject, so the
 * purge's Clerk step (`clerkUserIdOf`) skips it: the test address keeps its
 * Clerk user and signs in again.
 */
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
