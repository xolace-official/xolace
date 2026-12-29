import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { drainListenProgress } from "../audio/progress";
import { forgetAnnouncementsRead } from "../chat/core/announcements";
import { drainChatBlocks } from "../chat/core/erasure";
import { drainReportsMade } from "../chat/moderation/reports";
import { drainRestrictions } from "../chat/moderation/restrictions";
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

export const purge = internalMutation({
	args: {},
	handler: async (ctx) => {
		const deletedUsers = await ctx.db
			.query("users")
			.withIndex("by_deletion", (q) => q.eq("accountStatus", "deleted"))
			.take(USER_BATCH_SIZE);

		if (deletedUsers.length === 0) {
			return;
		}

		for (const user of deletedUsers) {
			await ctx.db.patch("users", user._id, { accountStatus: "purging" });
			if (await ctx.db.get("emotional_profiles", user.emotionalProfileId)) {
				await ctx.db.patch("emotional_profiles", user.emotionalProfileId, {
					erasedAt: Date.now(),
				});
			}
			await ctx.scheduler.runAfter(0, internal.jobs.accountDeletion.purgeUser, {
				userId: user._id,
			});
		}
	},
	returns: v.null(),
});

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
			drainChatBlocks,
			forgetAnnouncementsRead,
			drainReactions,
			drainReportsMade,
			// Before this one the bans on them are as they were. So is their sign-in, until
			// `finalizePurge`: what has to outlive the account for a ban goes here.
			drainRestrictions,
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
			if (await step(ctx, profileId)) {
				hasMore = true;
			}
		}

		if (hasMore) {
			await ctx.scheduler.runAfter(0, internal.jobs.accountDeletion.purgeUser, {
				userId: args.userId,
			});
			return;
		}

		await finalizePurge(ctx, profileId, user);
	},
	returns: v.null(),
});
