import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import {
	backfillStatus,
	backfillStatusValidator,
	MAX_NAMED_USERS,
	pauseRun,
	planRun,
	resumeArgs,
	resumeRun,
	startOrResume,
} from "../memory/backfill";
import { userByClerkId } from "./userLookup";

// =============================================================
// THE ADMIN MEMORY BACKFILL (#1086): plan, start, pause and resume the memory
// backfill (memory/backfill.ts) for everyone active in the last 90 days, or
// for users named by Clerk user id, over their full history if asked. A plan
// spends nothing: `backfill` shows its size and estimated cost once it is
// `ready`, and only `startBackfill` reads. Every step writes an audit row.
// =============================================================

/** Runs `recentBackfills` lists. */
const RECENT = 10;

type BackfillAction = Extract<
	Doc<"admin_audit_log">["action"],
	`memory_backfill_${string}`
>;

async function audit(
	ctx: MutationCtx & { identity: { subject: string } },
	action: BackfillAction,
	backfillId: Id<"memory_backfills">,
	targetClerkUserId?: string
): Promise<void> {
	await ctx.db.insert("admin_audit_log", {
		action,
		adminClerkUserId: ctx.identity.subject,
		at: Date.now(),
		backfillId,
		...(targetClerkUserId === undefined ? {} : { targetClerkUserId }),
	});
}

/**
 * Plan a backfill: everyone with a session in the last 90 days, or the users
 * named (all their sessions with `fullHistory`). Returns the run and the
 * Clerk user ids it found no one for. Nothing is read until `startBackfill`.
 */
export const planBackfill = adminMutation({
	args: {
		clerkUserIds: v.optional(v.array(v.string())),
		fullHistory: v.optional(v.boolean()),
	},
	handler: async (ctx, { clerkUserIds, fullHistory }) => {
		const named = clerkUserIds ? [...new Set(clerkUserIds)] : undefined;
		if (named && named.length > MAX_NAMED_USERS) {
			throw new ConvexError({
				code: "invalid_args",
				message: `Name at most ${MAX_NAMED_USERS} users.`,
			});
		}
		const profileIds: Id<"emotional_profiles">[] = [];
		const found: string[] = [];
		const unknown: string[] = [];
		for (const clerkUserId of named ?? []) {
			const user = await userByClerkId(ctx, ctx.identity.issuer, clerkUserId);
			if (user) {
				profileIds.push(user.emotionalProfileId);
				found.push(clerkUserId);
			} else {
				unknown.push(clerkUserId);
			}
		}
		if (named && profileIds.length === 0) {
			throw new ConvexError({
				code: "user_not_found",
				message: "None of the users named was found.",
			});
		}
		const backfillId = await planRun(ctx, {
			...(named ? { profileIds } : {}),
			...(fullHistory ? { fullHistory } : {}),
			requestedBy: ctx.identity.subject,
		});
		if (named) {
			for (const clerkUserId of found) {
				await audit(ctx, "memory_backfill_planned", backfillId, clerkUserId);
			}
		} else {
			await audit(ctx, "memory_backfill_planned", backfillId);
		}
		return { backfillId, unknown };
	},
	returns: v.object({
		backfillId: v.id("memory_backfills"),
		unknown: v.array(v.string()),
	}),
});

/** Start reading a planned run, once its size and cost have been seen. */
export const startBackfill = adminMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		await startOrResume(ctx, backfillId, ["ready"]);
		await audit(ctx, "memory_backfill_started", backfillId);
		return null;
	},
	returns: v.null(),
});

/** Stop a running run after the step in hand. */
export const pauseBackfill = adminMutation({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		await pauseRun(ctx, backfillId);
		await audit(ctx, "memory_backfill_paused", backfillId);
		return null;
	},
	returns: v.null(),
});

/**
 * Go on with a paused or stalled run from where each user was left;
 * `skipUser` leaves out the user a stalled run is stuck on.
 */
export const resumeBackfill = adminMutation({
	args: resumeArgs,
	handler: async (ctx, args) => {
		await resumeRun(ctx, args);
		await audit(ctx, "memory_backfill_resumed", args.backfillId);
		return null;
	},
	returns: v.null(),
});

/** One run's size, estimated cost and progress. */
export const backfill = adminQuery({
	args: { backfillId: v.id("memory_backfills") },
	handler: async (ctx, { backfillId }) => {
		const run = await ctx.db.get("memory_backfills", backfillId);
		return run ? backfillStatus(run) : null;
	},
	returns: v.union(v.null(), backfillStatusValidator),
});

/** The latest runs, newest first. */
export const recentBackfills = adminQuery({
	args: {},
	handler: async (ctx) =>
		(await ctx.db.query("memory_backfills").order("desc").take(RECENT)).map(
			backfillStatus
		),
	returns: v.array(backfillStatusValidator),
});
