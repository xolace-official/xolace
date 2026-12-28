import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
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
 * The seekers with a report of them open. Only one who has or had a chat with them counts, so new
 * accounts can't pause anyone. A worry about someone's safety says nothing against them.
 */
async function seekersReporting(
	ctx: MutationCtx,
	xolacerProfileId: ProfileId,
	now: number
): Promise<Set<ProfileId>> {
	const seekers = new Set<ProfileId>();
	for await (const report of ctx.db
		.query("moderation_reports")
		.withIndex("by_subject_and_createdAt", (q) =>
			q
				.eq("subjectProfileId", xolacerProfileId)
				.gte("createdAt", now - WITHIN_MS)
		)) {
		const { conversationId, priority, reason, reporterProfileId, status } =
			report;
		if (
			reporterProfileId &&
			(conversationId ||
				(await hadChat(ctx, reporterProfileId, xolacerProfileId))) &&
			// Of them as a Xolacer: they can be someone's seeker too.
			priority === "xolacer" &&
			reason !== "safety_concern" &&
			status === "open"
		) {
			seekers.add(reporterProfileId);
		}
	}
	return seekers;
}

/** Call it after each report of someone. */
export async function pauseIfReported(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
): Promise<void> {
	const xolacer = await getXolacerProfileByProfileId(ctx, profileId);
	if (
		!xolacer ||
		xolacer.moderationPausedAt !== undefined ||
		(await seekersReporting(ctx, profileId, now)).size < SEEKERS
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

/** Staff's, once they have looked. What was declined meanwhile stays declined. */
export async function unpause(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<void> {
	const xolacer = await getXolacerProfileByProfileId(ctx, profileId);
	if (xolacer) {
		await ctx.db.patch("xolacer_profiles", xolacer._id, {
			moderationPausedAt: undefined,
		});
	}
}

/** Whoever waits for an answer gets a no now, and not after two days. */
export const declineWaitingFor = internalMutation({
	args: { xolacerProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { xolacerProfileId }) => {
		const now = Date.now();
		// Staff may have lifted it first.
		if (!isPaused(await getXolacerProfileByProfileId(ctx, xolacerProfileId))) {
			return null;
		}
		const waiting = await ctx.db
			.query("xolacer_conversations")
			.withIndex("by_xolacer_and_status", (q) =>
				q.eq("xolacerProfileId", xolacerProfileId).eq("status", "requested")
			)
			.take(BATCH);
		for (const chat of waiting) {
			await (requestLapsed(chat, now) ? lapseWaiting : declineWaiting)(
				ctx,
				chat
			);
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
