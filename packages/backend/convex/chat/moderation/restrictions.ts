import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { serverNow } from "../../lib/queryClock";
import { isHoldingTextOf } from "../core/removedText";
import { chatLive } from "../live";
import { hasRecord, isKeptAfter } from "./banRecord";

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
			// Only one that came back with a new account ends, and only then is the clock read.
			const { endsAt = Number.POSITIVE_INFINITY } = row;
			if (endsAt === Number.POSITIVE_INFINITY || endsAt > serverNow()) {
				return { kind: "ban" };
			}
			continue;
		}
		until = Math.max(until, row.until ?? 0);
	}
	return until > now ? { kind: "restrict", until } : null;
}

/** Whether Xolace took chat off this person's account. */
export const isBanned = async (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> =>
	// No restriction outlasts this, so only a ban is left: the clock is read for one with an end.
	(await sanctionOn(ctx, profileId, Number.POSITIVE_INFINITY)) !== null;

/**
 * Whether all that bans them came from an account they deleted (`returning.ts`), and so ends with
 * its record. What they did on this one can still bring a ban of its own.
 */
export async function isOnlyBannedByReturn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const rows = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) => q.eq("profileId", profileId))
		.collect();
	const bans = rows.filter(
		({ endsAt = Number.POSITIVE_INFINITY, kind, liftedAt }) =>
			kind === "ban" && liftedAt === undefined && endsAt > serverNow()
	);
	return bans.length > 0 && bans.every(({ returnOf }) => returnOf);
}

const BATCH = 100;

/**
 * Account deletion: every restriction and ban on this person. With Chat v1 on, the chats keep what
 * they said for staff a while, and how long goes by these too (`hold.ts`): each is marked, and the
 * daily sweep deletes it (`dropLeftBehind`). So is a ban that has to outlive the account, whatever
 * the switch (`banRecord.ts`). True while more remain.
 */
export async function drainRestrictions(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const rows = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_accountDeletedAt", (q) =>
			q.eq("profileId", profileId).eq("accountDeletedAt", undefined)
		)
		.take(BATCH);
	const accountDeletedAt = Date.now();
	for (const row of rows) {
		await (chatLive() || isKeptAfter(row, accountDeletedAt)
			? ctx.db.patch("moderation_restrictions", row._id, { accountDeletedAt })
			: ctx.db.delete("moderation_restrictions", row._id));
	}
	return rows.length === BATCH;
}

/**
 * Deletes these restrictions of deleted accounts, where nothing the person said is held any more,
 * and no record of a ban is left. One whose account was signed in to again, before it was all gone, goes on.
 */
export async function dropLeftBehind(
	ctx: MutationCtx,
	rows: Doc<"moderation_restrictions">[]
): Promise<void> {
	for (const { _id, profileId } of rows) {
		if (
			!(
				(await ctx.db.get("emotional_profiles", profileId)) ||
				(await isHoldingTextOf(ctx, profileId)) ||
				(await hasRecord(ctx, _id))
			)
		) {
			await ctx.db.delete("moderation_restrictions", _id);
		}
	}
}
