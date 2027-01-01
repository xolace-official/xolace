import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { requestLapsed } from "../lib/conversationGating";
import { declineWaiting } from "./answer";
import { lapseWaiting } from "./expiry";
import { getXolacerProfileByProfileId, isPaused, loadPairRows } from "./read";

/**
 * A Xolacer whom two seekers reported is nowhere to be found, and can't be asked, until staff have
 * looked (`docs/plan/chat-v1.md` §5.4). Their chats go on, resting ones too. Nothing tells them why
 * fewer people ask.
 */

type ProfileId = Id<"emotional_profiles">;

const WITHIN_MS = 30 * 24 * 60 * 60 * 1000;
const SEEKERS = 2;
const BATCH = 50;

/** From their page, a seeker can report someone they never talked to. */
const hadChat = async (
	ctx: MutationCtx,
	seeker: ProfileId,
	xolacer: ProfileId
): Promise<boolean> =>
	(await loadPairRows(ctx, seeker, xolacer)).forward?.acceptedAt !== undefined;

/**
 * The seeker a report counts from, if it counts: one about the Xolacer as a Xolacer, by someone who
 * has or had a chat with them by then, so new accounts can't pause anyone. A worry about someone's
 * safety says nothing against them. Kept on the report, so that no other one is read.
 */
export async function seekerCounted(
	ctx: MutationCtx,
	{
		conversationId,
		priority,
		reason,
		reporterProfileId,
		subjectProfileId,
	}: Pick<
		Doc<"moderation_reports">,
		| "conversationId"
		| "priority"
		| "reason"
		| "reporterProfileId"
		| "subjectProfileId"
	>
): Promise<ProfileId | undefined> {
	const counts =
		reporterProfileId &&
		priority === "xolacer" &&
		reason !== "safety_concern" &&
		(conversationId ||
			(await hadChat(ctx, reporterProfileId, subjectProfileId)));
	return counts ? reporterProfileId : undefined;
}

/** Whether enough seekers have a report of them open. It goes from seeker to seeker, however many reports each made. */
async function isReportedEnough(
	ctx: MutationCtx,
	{
		emotionalProfileId: xolacerProfileId,
		pauseLiftedAt = 0,
	}: Doc<"xolacer_profiles">,
	now: number
): Promise<boolean> {
	// Staff had those from before in front of them when they lifted the last pause.
	const after = Math.max(now - WITHIN_MS - 1, pauseLiftedAt);
	let found = 0;
	let last: ProfileId | undefined;
	while (found < SEEKERS) {
		const next = await ctx.db
			.query("moderation_reports")
			.withIndex("by_subject_status_countedFrom_and_createdAt", (q) =>
				q
					.eq("subjectProfileId", xolacerProfileId)
					.eq("status", "open")
					.gt("countedFrom", last)
			)
			.first();
		if (!next?.countedFrom) {
			return false;
		}
		last = next.countedFrom;
		const recent = await ctx.db
			.query("moderation_reports")
			.withIndex("by_subject_status_countedFrom_and_createdAt", (q) =>
				q
					.eq("subjectProfileId", xolacerProfileId)
					.eq("status", "open")
					.eq("countedFrom", last)
					.gt("createdAt", after)
			)
			.first();
		if (recent) {
			found += 1;
		}
	}
	return true;
}

/** When staff last lifted a pause. What was reported by then counts towards no other. */
export const lastLiftedAt = async (
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<number | undefined> =>
	(await getXolacerProfileByProfileId(ctx, profileId))?.pauseLiftedAt;

/** Call it after each report that counts. */
export async function pauseIfReported(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
): Promise<void> {
	const xolacer = await getXolacerProfileByProfileId(ctx, profileId);
	if (
		!xolacer ||
		xolacer.moderationPausedAt !== undefined ||
		!(await isReportedEnough(ctx, xolacer, now))
	) {
		return;
	}
	await ctx.db.patch("xolacer_profiles", xolacer._id, {
		moderationPausedAt: now,
	});
	await ctx.scheduler.runAfter(0, internal.xolacers.pause.declineWaitingFor, {
		xolacerProfileId: profileId,
	});
}

/**
 * Staff's, once they have looked. What was declined meanwhile stays declined, and the reports there
 * were don't count again. False if they weren't paused.
 */
export async function unpause(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
): Promise<boolean> {
	const xolacer = await getXolacerProfileByProfileId(ctx, profileId);
	if (!(xolacer && isPaused(xolacer))) {
		return false;
	}
	await ctx.db.patch("xolacer_profiles", xolacer._id, {
		moderationPausedAt: undefined,
		pauseLiftedAt: now,
	});
	return true;
}

/** Staff took the role from them (`admin/xolacers.ts`). Given back, they can be asked again. */
const isRevoked = async (ctx: MutationCtx, profileId: ProfileId) =>
	(
		await ctx.db
			.query("users")
			.withIndex("by_emotional_profile", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.unique()
	)?.isXolacer !== true;

/**
 * Whoever waits for an answer gets a no now, and not after two days: of a Xolacer who is paused,
 * or no longer one.
 */
export const declineWaitingFor = internalMutation({
	args: { xolacerProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { xolacerProfileId }) => {
		const now = Date.now();
		// Staff may have lifted it, or given the role back, first.
		if (
			!(
				isPaused(await getXolacerProfileByProfileId(ctx, xolacerProfileId)) ||
				(await isRevoked(ctx, xolacerProfileId))
			)
		) {
			return null;
		}
		const waiting = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_xolacer_and_status", (q) =>
				q.eq("xolacerProfileId", xolacerProfileId).eq("status", "requested")
			)
			.take(BATCH);
		for (const chat of waiting) {
			if (requestLapsed(chat, now)) {
				await lapseWaiting(ctx, chat);
			} else {
				await declineWaiting(ctx, chat, { isTheirs: false });
			}
		}
		if (waiting.length === BATCH) {
			await ctx.scheduler.runAfter(
				0,
				internal.xolacers.pause.declineWaitingFor,
				{ xolacerProfileId }
			);
		}
		return null;
	},
	returns: v.null(),
});
