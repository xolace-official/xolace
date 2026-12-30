import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { KEPT_MS } from "./closing";

/** For how long what someone said and took back is held beyond its 30 days (ADR 0016). */

type ProfileId = Id<"emotional_profiles">;

/** When a restriction was over. */
const overAt = ({
	createdAt,
	liftedAt = Number.POSITIVE_INFINITY,
	until = createdAt,
}: Doc<"moderation_restrictions">): number => Math.min(until, liftedAt);

const reportsOf = (
	ctx: QueryCtx,
	profileId: ProfileId,
	status: Doc<"moderation_reports">["status"]
) =>
	ctx.db
		.query("moderation_reports")
		.withIndex("by_subject_status_and_resolvedAt", (q) =>
			q.eq("subjectProfileId", profileId).eq("status", status)
		)
		.order("desc")
		.first();

/**
 * Until when their removed words are held: 30 days from when the last report of them was closed, or
 * their last restriction was over. `running` while one still is: nobody can say yet.
 */
export async function heldFor(
	ctx: QueryCtx,
	profileId: ProfileId,
	now: number
): Promise<number | "running"> {
	if (await reportsOf(ctx, profileId, "open")) {
		return "running";
	}
	let over = 0;
	for (const status of ["actioned", "dismissed"] as const) {
		const last = await reportsOf(ctx, profileId, status);
		over = Math.max(over, last?.resolvedAt ?? 0);
	}
	let restricted = 0;
	let banned = Number.POSITIVE_INFINITY;
	// A person has a handful of these at most: each was a moderator's decision.
	for await (const row of ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) =>
			q.eq("profileId", profileId)
		)) {
		if (row.kind === "restrict") {
			restricted = Math.max(restricted, overAt(row));
			continue;
		}
		// A ban is never over, so for this it is over as it is made: the last, where one came back.
		over = Math.max(over, row.createdAt);
		if (row.liftedAt === undefined) {
			banned = Math.min(banned, row.createdAt);
		}
	}
	// Under a ban a restriction stops nothing more, so it holds nothing for longer either.
	over = Math.max(over, Math.min(restricted, banned));
	return over > now ? "running" : over + KEPT_MS;
}
