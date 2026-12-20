import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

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
