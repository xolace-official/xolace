import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../../_generated/server";
import { codesOf } from "./signIns";

/**
 * What is left of a ban once its account is deleted, so that a new account with the same sign-in
 * has no chat either: the ban itself, and codes made from the sign-ins (`signIns.ts`). One year from
 * the day of the ban, or until staff lift it.
 *
 * It is made as the last thing before the account goes, while Clerk still has it. A new account that
 * matches (`returning.ts`) gets a ban of its own that says which it came from (`returnOf`) and ends
 * with it. When that account goes too, its sign-ins join the same record, whose end stays.
 */

type ProfileId = Id<"emotional_profiles">;
type Ban = Doc<"moderation_restrictions">;

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
/** Longer than an action that reads Clerk takes. */
const AT_WORK_MS = 5 * 60 * 1000;
/** One each time the job that deletes accounts comes by: every two hours in production. */
const MOST_TRIES = 5;
const SWEEP = 100;

const endOf = ({ createdAt }: Ban) => createdAt + YEAR_MS;

/** Whether this one has to outlive its account. */
export const isKeptAfter = (row: Ban, now: number): boolean =>
	row.kind === "ban" &&
	row.liftedAt === undefined &&
	(row.returnOf !== undefined || endOf(row) > now);

/** Their bans that have to, each with the one its record belongs to: itself, unless it came back. */
async function bansToKeep(
	ctx: QueryCtx,
	profileId: ProfileId,
	now: number
): Promise<{ own: Ban; root: Ban }[]> {
	const kept: { own: Ban; root: Ban }[] = [];
	for await (const own of ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) =>
			q.eq("profileId", profileId)
		)) {
		const root = own.returnOf
			? await ctx.db.get("moderation_restrictions", own.returnOf)
			: own;
		if (isKeptAfter(own, now) && root && isKeptAfter(root, now)) {
			kept.push({ own, root });
		}
	}
	return kept;
}

/**
 * Whether an account that is being deleted has to wait for its record, which this then starts. A
 * read that failed is tried again as the deletion is next taken up, a few times: the deletion was
 * promised, so in the end it goes on without.
 */
export async function waitsForRecord(
	ctx: MutationCtx,
	{
		_id: userId,
		deletionRequestedAt = 0,
		emotionalProfileId,
	}: Pick<Doc<"users">, "_id" | "deletionRequestedAt" | "emotionalProfileId">
): Promise<boolean> {
	const now = Date.now();
	const [first] = await bansToKeep(ctx, emotionalProfileId, now);
	if (!first) {
		return false;
	}
	const { _id, signInsRead } = first.own;
	// One from a deletion that they called off says nothing of how they sign in now.
	const last =
		signInsRead && signInsRead.at >= deletionRequestedAt ? signInsRead : null;
	if (last?.isDone) {
		return false;
	}
	if (last && last.at + AT_WORK_MS > now) {
		return true;
	}
	if (last && last.tries >= MOST_TRIES) {
		console.error(`[ban record] ${userId} is deleted without one`);
		return false;
	}
	await ctx.db.patch("moderation_restrictions", _id, {
		signInsRead: { at: now, isDone: false, tries: (last?.tries ?? 0) + 1 },
	});
	await ctx.scheduler.runAfter(0, internal.chat.moderation.banRecord.read, {
		userId,
	});
	return true;
}

/** How they sign in, for as long as the account is in this standing. */
export const signInOf = internalQuery({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const user = await ctx.db.get("users", userId);
		return (
			user && {
				isActive: user.accountStatus === "active",
				tokenIdentifier: user.tokenIdentifier,
			}
		);
	},
	returns: v.union(
		v.null(),
		v.object({ isActive: v.boolean(), tokenIdentifier: v.string() })
	),
});

export const read = internalAction({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const { banRecord } = internal.chat.moderation;
		const signIn = await ctx.runQuery(banRecord.signInOf, { userId });
		if (!signIn || signIn.isActive) {
			return null;
		}
		const { tokenIdentifier } = signIn;
		const found = await codesOf({ tokenIdentifier, userId });
		if (found.kind === "missing") {
			console.error(`[ban record] ${userId} is gone from Clerk already`);
		}
		if (found.kind !== "later") {
			await ctx.runMutation(banRecord.write, {
				codes: found.kind === "read" ? found.codes : [],
				userId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** Adds these to the record of each ban on them, once each, and lets the deletion go on. */
export const write = internalMutation({
	args: { codes: v.array(v.string()), userId: v.id("users") },
	handler: async (ctx, { codes, userId }) => {
		const user = await ctx.db.get("users", userId);
		if (
			user?.accountStatus !== "deleted" &&
			user?.accountStatus !== "purging"
		) {
			return null;
		}
		const now = Date.now();
		// As they are now: staff may have lifted one while Clerk was asked.
		for (const { own, root } of await bansToKeep(
			ctx,
			user.emotionalProfileId,
			now
		)) {
			for (const code of codes) {
				const same = await ctx.db
					.query("moderation_ban_codes")
					.withIndex("by_code_and_ban", (q) =>
						q.eq("code", code).eq("banId", root._id)
					)
					.first();
				if (!same) {
					await ctx.db.insert("moderation_ban_codes", {
						banId: root._id,
						code,
						endsAt: endOf(root),
					});
				}
			}
			await ctx.db.patch("moderation_restrictions", own._id, {
				signInsRead: {
					at: now,
					isDone: true,
					tries: own.signInsRead?.tries ?? 1,
				},
			});
		}
		await ctx.scheduler.runAfter(0, internal.jobs.accountDeletion.purgeUser, {
			userId,
		});
		return null;
	},
	returns: v.null(),
});

export const hasRecord = async (
	ctx: QueryCtx,
	banId: Id<"moderation_restrictions">
): Promise<boolean> =>
	(await ctx.db
		.query("moderation_ban_codes")
		.withIndex("by_ban", (q) => q.eq("banId", banId))
		.first()) !== null;

/**
 * As the account goes, and with it: a ban with a record now has an end, and one that came back is no
 * longer needed, since the account that it was on is gone.
 */
export async function leaveRecord(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<void> {
	const rows = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) => q.eq("profileId", profileId))
		.collect();
	for (const row of rows) {
		if (row.returnOf) {
			await ctx.db.delete("moderation_restrictions", row._id);
		} else if (await hasRecord(ctx, row._id)) {
			const endsAt = endOf(row);
			await ctx.db.patch("moderation_restrictions", row._id, {
				endsAt,
				until: endsAt,
			});
		}
	}
}

/** The bans that came of this one, on accounts made since. */
async function dropReturned(
	ctx: MutationCtx,
	banId: Id<"moderation_restrictions">
): Promise<void> {
	const rows = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_returnOf", (q) => q.eq("returnOf", banId))
		.collect();
	for (const { _id } of rows) {
		await ctx.db.delete("moderation_restrictions", _id);
	}
}

/** The bans on this account that nobody lifted, each as the one it came from. */
export async function bansOn(ctx: QueryCtx, profileId: ProfileId) {
	const rows = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) => q.eq("profileId", profileId))
		.collect();
	return rows
		.filter(({ kind, liftedAt }) => kind === "ban" && liftedAt === undefined)
		.map(({ _id, returnOf }) => returnOf ?? _id);
}

/**
 * Lifts a ban for the person, not for the account: on all that it came to, with its record, and with
 * any other ban that an account or a sign-in of theirs ties to it. Staff are told that this gives
 * chat back on every account. Answers what it lifted.
 */
export async function liftBan(
	ctx: MutationCtx,
	{ _id, returnOf }: Ban,
	at: number
): Promise<Ban[]> {
	const lifted: Ban[] = [];
	// Grows as others are found.
	const theirs = new Set([returnOf ?? _id]);
	for (const banId of theirs) {
		const root = await ctx.db.get("moderation_restrictions", banId);
		const profiles = root ? [root.profileId] : [];
		const returned = await ctx.db
			.query("moderation_restrictions")
			.withIndex("by_returnOf", (q) => q.eq("returnOf", banId))
			.collect();
		profiles.push(...returned.map(({ profileId }) => profileId));
		for (const profileId of profiles) {
			for (const other of await bansOn(ctx, profileId)) {
				theirs.add(other);
			}
		}
		const codes = await ctx.db
			.query("moderation_ban_codes")
			.withIndex("by_ban", (q) => q.eq("banId", banId))
			.collect();
		for (const { _id: codeId, code } of codes) {
			for await (const same of ctx.db
				.query("moderation_ban_codes")
				.withIndex("by_code_and_ban", (q) => q.eq("code", code))) {
				theirs.add(same.banId);
			}
			await ctx.db.delete("moderation_ban_codes", codeId);
		}
		if (root) {
			await ctx.db.patch("moderation_restrictions", banId, { liftedAt: at });
			lifted.push(root);
		}
		await dropReturned(ctx, banId);
	}
	return lifted;
}

/** The daily sweep's: records whose year is over, with the bans that came of them. */
export const dropOver = internalMutation({
	args: {},
	handler: async (ctx) => {
		const over = await ctx.db
			.query("moderation_ban_codes")
			.withIndex("by_endsAt", (q) => q.lte("endsAt", Date.now()))
			.take(SWEEP);
		for (const { _id } of over) {
			await ctx.db.delete("moderation_ban_codes", _id);
		}
		for (const banId of new Set(over.map((one) => one.banId))) {
			await dropReturned(ctx, banId);
		}
		if (over.length === SWEEP) {
			await ctx.scheduler.runAfter(
				0,
				internal.chat.moderation.banRecord.dropOver,
				{}
			);
		}
		return null;
	},
	returns: v.null(),
});
