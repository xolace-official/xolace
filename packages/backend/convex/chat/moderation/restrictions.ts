import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/** What Xolace has in force against this person: a ban, or the restriction that ends last. */
export async function sanctionOn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<{ kind: "ban" } | { kind: "restrict"; until: number } | null> {
	let until = now;
	// A person has a handful of these at most: each was a moderator's decision.
	for await (const row of ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) =>
			q.eq("profileId", profileId)
		)) {
		if (row.liftedAt !== undefined) {
			continue;
		}
		if (row.kind === "ban") {
			return { kind: "ban" };
		}
		until = Math.max(until, row.until ?? 0);
	}
	return until > now ? { kind: "restrict", until } : null;
}

const BATCH = 100;

/** Account deletion: every restriction and ban on this person. True while more remain. */
export async function drainRestrictions(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const rows = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) => q.eq("profileId", profileId))
		.take(BATCH);
	for (const row of rows) {
		await ctx.db.delete("moderation_restrictions", row._id);
	}
	return rows.length === BATCH;
}
