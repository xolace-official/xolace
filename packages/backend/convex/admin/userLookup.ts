import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * A user's row by Clerk user id, from the admin's own issuer: admin and the
 * app share one Clerk instance. Used by the admin views that look one user
 * up (outreach #775, memory #1085).
 */
export async function userByClerkId(
	ctx: QueryCtx,
	issuer: string,
	clerkUserId: string
): Promise<Doc<"users"> | null> {
	return await ctx.db
		.query("users")
		.withIndex("by_token", (q) =>
			q.eq("tokenIdentifier", `${issuer}|${clerkUserId}`)
		)
		.unique();
}
