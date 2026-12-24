import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** Nobody decides on a kit they made or entered (#1244, #1246, #1247). */

export type AdminCtx = QueryCtx & {
	identity: { subject: string; tokenIdentifier: string };
};

/** Whether this admin is the maker, by the account they use the app with. */
export async function isMaker(
	ctx: AdminCtx,
	makerUserId: Id<"emotional_profiles"> | undefined
): Promise<boolean> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_token", (q) =>
			q.eq("tokenIdentifier", ctx.identity.tokenIdentifier)
		)
		.unique();
	return (
		user !== null &&
		makerUserId !== undefined &&
		makerUserId === user.emotionalProfileId
	);
}

/** Whether they made this kit, or entered any version of it. */
export async function ownsKit(
	ctx: AdminCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	for await (const { enteredBy } of ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_decidedAt", (q) => q.eq("kitId", kit._id))) {
		if (enteredBy === ctx.identity.subject) {
			return true;
		}
	}
	return await isMaker(ctx, kit.makerUserId);
}
