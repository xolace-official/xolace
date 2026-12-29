import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import { drainListenProgress } from "../audio/progress";
import { forgetAnnouncementsRead } from "../chat/core/announcements";
import { waitsForRecord } from "../chat/moderation/banRecord";
import { drainReportsMade } from "../chat/moderation/reports";
import { drainRestrictions } from "../chat/moderation/restrictions";
import { drainSignInChecks } from "../chat/moderation/returning";
import { drainReactions } from "../chat/reactionTotals";
import { drainCreditRecords } from "../credits/erasure";
import { drainFollowUpCards } from "../followUps/erasure";
import {
	drainGiftOffers,
	drainGiftSignatureChecks,
	drainGiftsClaimed,
	drainGiftsGiven,
} from "../gifts/erasure";
import { drainKitInstalls, releaseKitsForDeletion } from "../kits/erasure";
import { drainBlocksMade, drainBlocksOnMaker } from "../kits/makerBlocks";
import { drainKitNotices } from "../kits/notices";
import { drainKitReports } from "../kits/reportCases";
import { drainMakerStanding } from "../kits/standing";
import { drainLettersForDeletion } from "../letters/erasure";
import { drainMemoryCost } from "../memory/costLedger";
import { drainMemoryItems } from "../memory/items";
import { drainMemoryProfile } from "../memory/profileStore";
import { drainPromptStates } from "../monthlyEvents/prompt";
import {
	drainChannelIdentities,
	drainLinkTokens,
	drainOutreach,
	eraseForDeletion,
} from "../outreach/erasure";
import { drainPieces } from "../pieces/erasure";
import { drainTalkHolds } from "../talk/erasure";
import { drainChats } from "../xolacers/accountDeletion";
import {
	drainPushDevices,
	drainRatingsGiven,
	drainRatingsReceived,
	drainSemanticVersions,
	finalizePurge,
} from "./accountDeletionFinalize";
import {
	drainAchievements,
	drainActivityLog,
	drainConsentRecords,
	drainEscalations,
	drainFeedback,
	drainFrozenDays,
	drainInsights,
	drainLibraryReads,
	drainNotifications,
	drainProductFeedback,
	drainQuotes,
	drainReports,
	drainResonances,
	drainSessions,
	drainSparkSpends,
	drainStretches,
	drainTalkDemos,
	drainWaitlist,
} from "./accountDeletionSteps";

const USER_BATCH_SIZE = 10;
/** Every run of `purgeUser` says that it was there, so one quiet for this long has stopped. */
const STOPPED_AFTER_MS = 3_600_000;

/** The cron's: begins with the accounts marked deleted, and goes on with those that stopped. */
export const purge = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const stopped = await ctx.db
			.query("users")
			.withIndex("by_accountStatus_and_updatedAt", (q) =>
				q
					.eq("accountStatus", "purging")
					.lte("updatedAt", now - STOPPED_AFTER_MS)
			)
			.take(USER_BATCH_SIZE);
		const deletedUsers = await ctx.db
			.query("users")
			.withIndex("by_deletion", (q) => q.eq("accountStatus", "deleted"))
			.take(USER_BATCH_SIZE);

		for (const user of deletedUsers) {
			if (await ctx.db.get("emotional_profiles", user.emotionalProfileId)) {
				await ctx.db.patch("emotional_profiles", user.emotionalProfileId, {
					erasedAt: now,
				});
			}
		}
		for (const { _id: userId } of [...deletedUsers, ...stopped]) {
			// Written here too, as a run that fails takes back what it wrote: this puts one that
			// always fails behind the others.
			await ctx.db.patch("users", userId, {
				accountStatus: "purging",
				updatedAt: now,
			});
			await ctx.scheduler.runAfter(0, internal.jobs.accountDeletion.purgeUser, {
				userId,
			});
		}
	},
	returns: v.null(),
});

const STACK_FRAME = /^\s+at .+:\d+:\d+\)?$/;

/** A stack begins with the message, where a line can look like a frame. Nothing if it isn't there. */
function withoutMessage({ message, stack = "" }: Error): string {
	const at = stack.indexOf(message);
	return at === -1 ? "" : stack.slice(at + message.length);
}

/**
 * Runs a step. Where it fails, says which account stopped at which step, then stops it. An error's own message can quote a row,
 * and so what someone wrote: only its kind and where it came from are logged.
 */
async function runStep<T>(
	userId: Id<"users">,
	step: string,
	run: () => Promise<T>
): Promise<T> {
	try {
		return await run();
	} catch (error) {
		const { name, stack } =
			error instanceof Error
				? { name: error.name, stack: withoutMessage(error) }
				: { name: typeof error, stack: "" };
		const frames = stack.split("\n").filter((line) => STACK_FRAME.test(line));
		console.error(
			[
				`[account deletion] ${userId} stopped at ${step}: ${name}`,
				...frames,
			].join("\n")
		);
	}
	// Outside the catch, with no cause: Convex logs what is thrown, and the cause has the message.
	throw new Error(`Account deletion stopped at ${step}`);
}

export const purgeUser = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		const user = await ctx.db.get("users", args.userId);
		if (!user) {
			return;
		}

		if (user.accountStatus !== "deleted" && user.accountStatus !== "purging") {
			return;
		}

		const profileId = user.emotionalProfileId;

		const steps = [
			eraseForDeletion,
			drainOutreach,
			drainChannelIdentities,
			drainLinkTokens,
			drainTalkHolds,
			drainSessions,
			drainFollowUpCards,
			drainEscalations,
			drainConsentRecords,
			drainNotifications,
			drainResonances,
			drainReports,
			drainFeedback,
			drainProductFeedback,
			drainQuotes,
			drainWaitlist,
			drainChats,
			forgetAnnouncementsRead,
			drainReactions,
			drainReportsMade,
			drainRestrictions,
			drainSignInChecks,
			drainRatingsGiven,
			drainRatingsReceived,
			drainSemanticVersions,
			drainPushDevices,
			drainLibraryReads,
			drainListenProgress,
			drainActivityLog,
			drainFrozenDays,
			drainStretches,
			drainInsights,
			drainAchievements,
			drainSparkSpends,
			drainTalkDemos,
			drainPromptStates,
			drainLettersForDeletion,
			releaseKitsForDeletion,
			drainMakerStanding,
			drainBlocksMade,
			drainBlocksOnMaker,
			drainKitNotices,
			drainKitReports,
			// The only step that paginates (a kit purge batch): Convex allows one
			// paginated query per function, and every step runs in this one.
			drainKitInstalls,
			drainPieces,
			drainCreditRecords,
			drainGiftsGiven,
			drainGiftsClaimed,
			drainGiftSignatureChecks,
			drainGiftOffers,
			drainMemoryCost,
			drainMemoryItems,
			drainMemoryProfile,
		];

		let hasMore = false;
		for (const step of steps) {
			if (await runStep(user._id, step.name, () => step(ctx, profileId))) {
				hasMore = true;
			}
		}

		if (hasMore) {
			await ctx.db.patch("users", user._id, { updatedAt: Date.now() });
			await ctx.scheduler.runAfter(0, internal.jobs.accountDeletion.purgeUser, {
				userId: args.userId,
			});
			return;
		}

		// Their sign-in is gone right after, so what a ban is remembered by is made before.
		if (
			await runStep(user._id, "waitsForRecord", () => waitsForRecord(ctx, user))
		) {
			return;
		}
		await runStep(user._id, "finalizePurge", () =>
			finalizePurge(ctx, profileId, user)
		);
	},
	returns: v.null(),
});
