import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
	internalAction,
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { CLERK_TIMEOUT_MS, deleteClerkUser } from "../integrations/clerk";

const RETRY_AFTER_MS = 30 * 60 * 1000;
const SWEEP_BATCH = 100;
const CLAIM_MS = 3 * CLERK_TIMEOUT_MS;

export function clerkUserIdOf(tokenIdentifier: string): string | null {
	const subject = tokenIdentifier.slice(tokenIdentifier.lastIndexOf("|") + 1);
	return subject.startsWith("user_") ? subject : null;
}

export async function queueClerkUserDeletion(
	ctx: MutationCtx,
	tokenIdentifier: string
): Promise<void> {
	const deletionId = await ctx.db.insert("clerk_user_deletions", {
		lastAttemptAt: Date.now(),
		tokenIdentifier,
	});
	await ctx.scheduler.runAfter(0, internal.jobs.clerkUserDeletion.attempt, {
		deletionId,
	});
}

export async function clerkDeletionInFlight(
	ctx: QueryCtx,
	tokenIdentifier: string
): Promise<boolean> {
	const rows = await ctx.db
		.query("clerk_user_deletions")
		.withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
		.collect();
	const now = Date.now();
	return rows.some(
		(row) => row.claimedAt !== undefined && now - row.claimedAt < CLAIM_MS
	);
}

export const claim = internalMutation({
	args: { deletionId: v.id("clerk_user_deletions") },
	handler: async (ctx, { deletionId }) => {
		const pending = await ctx.db.get("clerk_user_deletions", deletionId);
		if (!pending) {
			return null;
		}
		const { tokenIdentifier } = pending;
		const account = await ctx.db
			.query("users")
			.withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
			.first();
		if (account) {
			await ctx.db.delete("clerk_user_deletions", deletionId);
			return null;
		}
		const now = Date.now();
		await ctx.db.patch("clerk_user_deletions", deletionId, {
			claimedAt: now,
			lastAttemptAt: now,
		});
		return tokenIdentifier;
	},
	returns: v.union(v.null(), v.string()),
});

export const release = internalMutation({
	args: { deletionId: v.id("clerk_user_deletions") },
	handler: async (ctx, { deletionId }) => {
		if (await ctx.db.get("clerk_user_deletions", deletionId)) {
			await ctx.db.patch("clerk_user_deletions", deletionId, {
				claimedAt: undefined,
			});
		}
		return null;
	},
	returns: v.null(),
});

export const settle = internalMutation({
	args: { deletionId: v.id("clerk_user_deletions") },
	handler: async (ctx, { deletionId }) => {
		if (await ctx.db.get("clerk_user_deletions", deletionId)) {
			await ctx.db.delete("clerk_user_deletions", deletionId);
		}
		return null;
	},
	returns: v.null(),
});

export const attempt = internalAction({
	args: { deletionId: v.id("clerk_user_deletions") },
	handler: async (ctx, { deletionId }) => {
		const tokenIdentifier = await ctx.runMutation(
			internal.jobs.clerkUserDeletion.claim,
			{ deletionId }
		);
		if (!tokenIdentifier) {
			return null;
		}
		const clerkUserId = clerkUserIdOf(tokenIdentifier);
		if (!clerkUserId) {
			console.error(`[clerk] not a Clerk user id, dropping ${deletionId}`);
		}
		if (!clerkUserId || (await deleteClerkUser(clerkUserId))) {
			await ctx.runMutation(internal.jobs.clerkUserDeletion.settle, {
				deletionId,
			});
		} else {
			await ctx.runMutation(internal.jobs.clerkUserDeletion.release, {
				deletionId,
			});
		}
		return null;
	},
	returns: v.null(),
});

export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const due = await ctx.db
			.query("clerk_user_deletions")
			.withIndex("by_last_attempt", (q) =>
				q.lt("lastAttemptAt", now - RETRY_AFTER_MS)
			)
			.take(SWEEP_BATCH);
		for (const pending of due) {
			await ctx.db.patch("clerk_user_deletions", pending._id, {
				lastAttemptAt: now,
			});
			await ctx.scheduler.runAfter(0, internal.jobs.clerkUserDeletion.attempt, {
				deletionId: pending._id,
			});
		}
		return null;
	},
	returns: v.null(),
});
