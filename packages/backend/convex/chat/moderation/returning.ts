import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../../_generated/server";
import { forgetPreviewCredentials } from "../../lib/pushNotifications";
import { serverNow } from "../../lib/queryClock";
import { chatLive } from "../live";
import { codesOf } from "./signIns";

/**
 * Whether someone who signs in was banned from chat on an account they have deleted since
 * (`banRecord.ts`). Clerk is asked as the account is made, at each sign-in, and at most once an hour
 * while they use chat: a sign-in can be added to an account at any time. Where nobody's ban is on
 * record, nobody is asked about.
 */

type User = Pick<Doc<"users">, "_id" | "emotionalProfileId">;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
/** How long chat waits, on a new account, for Clerk to say who this is. */
const WAIT_MS = 24 * HOUR_MS;
/** How long until a new account is first asked about again, and then twice as long each time. */
const AGAIN_MS = 2 * MINUTE_MS;

const checkOn = (ctx: QueryCtx, profileId: Id<"emotional_profiles">) =>
	ctx.db
		.query("moderation_sign_in_checks")
		.withIndex("by_profile", (q) => q.eq("profileId", profileId))
		.unique();

/** Whether chat isn't open yet on this new account, as nobody could say whose it is. */
export async function isWaiting(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const waitsUntil = (await checkOn(ctx, profileId))?.waitsUntil;
	return waitsUntil !== undefined && waitsUntil > serverNow();
}

async function ask(
	ctx: MutationCtx,
	{ _id: userId, emotionalProfileId: profileId }: User,
	{ every, waitsUntil }: { every: number; waitsUntil?: number }
): Promise<void> {
	const now = Date.now();
	const last = await checkOn(ctx, profileId);
	if (last && last.askedAt + every > now) {
		return;
	}
	if (!(await ctx.db.query("moderation_ban_codes").first())) {
		return;
	}
	if (last) {
		await ctx.db.patch("moderation_sign_in_checks", last._id, { askedAt: now });
	} else {
		await ctx.db.insert("moderation_sign_in_checks", {
			askedAt: now,
			profileId,
			waitsUntil,
		});
	}
	const { check: checking, askAgain: again } =
		internal.chat.moderation.returning;
	await ctx.scheduler.runAfter(0, checking, { userId });
	if (!last && waitsUntil !== undefined) {
		await ctx.scheduler.runAfter(AGAIN_MS, again, { userId });
	}
}

/** On an account that was just made: chat waits for the answer. */
export const askAtSignUp = (ctx: MutationCtx, user: User) =>
	ask(ctx, user, { every: 0, waitsUntil: Date.now() + WAIT_MS });
export const askAtSignIn = (ctx: MutationCtx, user: User) =>
	ask(ctx, user, { every: MINUTE_MS });
export const askInChat = (ctx: MutationCtx, user: User) =>
	ask(ctx, user, { every: HOUR_MS });

export const check = internalAction({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const { banRecord, returning } = internal.chat.moderation;
		const signIn = await ctx.runQuery(banRecord.signInOf, { userId });
		if (!signIn?.isActive) {
			return null;
		}
		const { tokenIdentifier } = signIn;
		const found = await codesOf({ tokenIdentifier, userId });
		// A new account that Clerk doesn't know yet is one it can't speak for.
		if (found.kind !== "later" && found.kind !== "missing") {
			await ctx.runMutation(returning.settle, {
				codes: found.kind === "read" ? found.codes : [],
				userId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * While chat waits for an answer on a new account: asks for it again, until the day is over, and then
 * opens chat. It calls itself, since `check` is an action, and one that is lost isn't run again.
 */
export const askAgain = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const user = await ctx.db.get("users", userId);
		const row = user && (await checkOn(ctx, user.emotionalProfileId));
		if (row?.waitsUntil === undefined) {
			return null;
		}
		if (row.waitsUntil <= Date.now()) {
			console.error(`[ban record] ${userId} has chat, though unchecked`);
			await ctx.db.patch("moderation_sign_in_checks", row._id, {
				waitsUntil: undefined,
			});
			return null;
		}
		const tries = (row.tries ?? 0) + 1;
		await ctx.db.patch("moderation_sign_in_checks", row._id, { tries });
		const { check: checking, askAgain: again } =
			internal.chat.moderation.returning;
		await ctx.scheduler.runAfter(0, checking, { userId });
		await ctx.scheduler.runAt(
			Math.min(
				row.waitsUntil,
				Date.now() + Math.min(HOUR_MS, AGAIN_MS * 2 ** tries)
			),
			again,
			{ userId }
		);
		return null;
	},
	returns: v.null(),
});

/** Bans whoever these sign-ins are on record for, until the record ends, and opens chat to others. */
export const settle = internalMutation({
	args: { codes: v.array(v.string()), userId: v.id("users") },
	handler: async (ctx, { codes, userId }) => {
		const user = await ctx.db.get("users", userId);
		if (user?.accountStatus !== "active") {
			return null;
		}
		const { emotionalProfileId: profileId } = user;
		const now = Date.now();
		const bans = new Map<Id<"moderation_restrictions">, number>();
		for (const code of codes) {
			for await (const { banId, endsAt } of ctx.db
				.query("moderation_ban_codes")
				.withIndex("by_code_and_ban", (q) => q.eq("code", code))) {
				if (endsAt > now) {
					bans.set(banId, endsAt);
				}
			}
		}
		for (const [banId, endsAt] of bans) {
			await banAgain(ctx, { banId, endsAt, now, profileId });
		}
		const row = await checkOn(ctx, profileId);
		if (row?.waitsUntil !== undefined) {
			await ctx.db.patch("moderation_sign_in_checks", row._id, {
				waitsUntil: undefined,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * The same ban, on this account too, by the same member of staff and with the same end. It does
 * all that a ban does (`sanctions.ban`).
 */
async function banAgain(
	ctx: MutationCtx,
	{
		banId,
		endsAt,
		now,
		profileId,
	}: {
		banId: Id<"moderation_restrictions">;
		endsAt: number;
		now: number;
		profileId: Id<"emotional_profiles">;
	}
): Promise<void> {
	const root = await ctx.db.get("moderation_restrictions", banId);
	const already = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_returnOf", (q) =>
			q.eq("returnOf", banId).eq("profileId", profileId)
		)
		.first();
	// Their own: they came back before the account that has it was gone.
	if (!root || root.profileId === profileId || already) {
		return;
	}
	const restrictionId = await ctx.db.insert("moderation_restrictions", {
		by: root.by,
		byClerkUserId: root.byClerkUserId,
		createdAt: now,
		endsAt,
		kind: "ban",
		profileId,
		reportId: root.reportId,
		returnOf: banId,
		until: endsAt,
	});
	await forgetPreviewCredentials(ctx, profileId);
	await ctx.scheduler.runAt(
		endsAt,
		internal.chat.moderation.restrictionOver.mark,
		{ restrictionId }
	);
	// With chat off, the daily check does it once chat is back.
	if (chatLive()) {
		await ctx.scheduler.runAfter(0, internal.xolacers.ban.endForBan, {
			profileId,
		});
	}
}

/** Account deletion: when they were last asked about. */
export async function drainSignInChecks(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const row = await checkOn(ctx, profileId);
	if (row) {
		await ctx.db.delete("moderation_sign_in_checks", row._id);
	}
	return false;
}
