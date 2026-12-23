import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internalMutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { hasPremium } from "../lib/premium";
import { rateLimiter } from "../lib/rateLimits";
import { type Understanding, understandingOf } from "../understanding";
import { kindlingAllowance, withFreeArg } from "./freeWeek";

const MINUTE_MS = 60_000;

/**
 * Convex stops any action at 10 minutes, so by then `generate.run` has ended
 * one way or another. The extra
 * minute covers the scheduler starting the run late under load.
 */
const ACTION_LIMIT_MS = 10 * MINUTE_MS;
const SCHEDULER_SLACK_MS = MINUTE_MS;

export const SETTING_UP_MAX_MS = ACTION_LIMIT_MS + SCHEDULER_SLACK_MS;

export const qualifiesForKindling = (understanding: Understanding | null) =>
	understanding?.supportNeed === "light" ||
	understanding?.supportNeed === "active";

export const kindlingSlot = (profileId: Id<"emotional_profiles">) => ({
	key: profileId,
});

export async function kindlingSlotOpen(
	ctx: Parameters<typeof rateLimiter.check>[0],
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	return (
		await rateLimiter.check(ctx, "pathsGenerate", kindlingSlot(profileId))
	).ok;
}

/** `withFree`: the app that ended the session sent it (`withFreeArg`). */
export async function queueKindling(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	withFree?: boolean
): Promise<void> {
	const settingUpAt = await markSettingUp(ctx, profileId, sessionId, withFree);
	await ctx.scheduler.runAfter(0, internal.ai.paths.generate.run, {
		emotionalProfileId: profileId,
		sessionId,
		...(settingUpAt === undefined ? {} : { settingUpAt }),
		...(withFree ? { withFree } : {}),
	});
}

async function markSettingUp(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	withFree: boolean | undefined
): Promise<number | undefined> {
	try {
		if (!(await willTry(ctx, profileId, sessionId, withFree))) {
			return undefined;
		}
		const settingUpAt = Date.now();
		await ctx.scheduler.runAfter(
			SETTING_UP_MAX_MS,
			internal.paths.settingUp.clear,
			{ sessionId, settingUpAt }
		);
		await ctx.db.patch("sessions", sessionId, {
			kindlingSettingUpAt: settingUpAt,
		});
		return settingUpAt;
	} catch (error) {
		console.error("kindling: setting-up mark skipped", {
			message: error instanceof Error ? error.message : String(error),
			sessionId,
		});
		return undefined;
	}
}

async function willTry(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	withFree: boolean | undefined
): Promise<boolean> {
	if (!qualifiesForKindling(await understandingOf(ctx, sessionId))) {
		return false;
	}
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile) {
		return false;
	}
	const { allowed } = await kindlingAllowance(ctx, profile, {
		now: Date.now(),
		withFree,
	});
	return allowed && (await kindlingSlotOpen(ctx, profileId));
}

export async function clearSettingUp(
	ctx: MutationCtx,
	sessionId: Id<"sessions">,
	settingUpAt: number
): Promise<void> {
	const session = await ctx.db.get("sessions", sessionId);
	if (session?.kindlingSettingUpAt !== settingUpAt) {
		return;
	}
	await ctx.db.patch("sessions", sessionId, {
		kindlingSettingUpAt: undefined,
	});
}

export const clear = internalMutation({
	args: { sessionId: v.id("sessions"), settingUpAt: v.number() },
	handler: async (ctx, args) => {
		await clearSettingUp(ctx, args.sessionId, args.settingUpAt);
		return null;
	},
	returns: v.null(),
});

/**
 * Whether a kindling is being set up for you right now, and from which
 * session; null when none is. Today's card shows "setting up" while this
 * returns a session, and nothing else decides it: no client timer. A live
 * kindling always wins, so this is null whenever `paths.getActive` has one.
 * Takes `withFree` like `getActive`.
 */
export const get = query({
	args: { withFree: withFreeArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!(args.withFree || (await hasPremium(ctx, profile)))) {
			return null;
		}
		const live = await ctx.db
			.query("paths")
			.withIndex("by_profile_and_status", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("status", "active")
			)
			.first();
		if (live) {
			return null;
		}
		const session = await ctx.db
			.query("sessions")
			.withIndex("by_emotionalProfileId_and_kindlingSettingUpAt", (q) =>
				q.eq("emotionalProfileId", profile._id).gt("kindlingSettingUpAt", 0)
			)
			.order("desc")
			.first();
		if (session?.kindlingSettingUpAt === undefined) {
			return null;
		}
		return { sessionId: session._id, startedAt: session.kindlingSettingUpAt };
	},
	returns: v.union(
		v.null(),
		v.object({
			sessionId: v.id("sessions"),
			/** When generation was queued; display only. */
			startedAt: v.number(),
		})
	),
});
