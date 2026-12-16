import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { drainListenProgress } from "../audio/progress";
import { drainCreditRecords } from "../credits/erasure";
import {
	drainGiftOffers,
	drainGiftSignatureChecks,
	drainGiftsClaimed,
	drainGiftsGiven,
} from "../gifts/erasure";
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
import {
	drainConversations,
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

/**
 * Sweep entry point: find accounts marked "deleted" and hand each one to
 * `purgeUser`, which drains that user's data across as many transactions as
 * it takes. This function deliberately owns no per-user deletion logic —
 * a single mutation cannot bound a user with thousands of sessions.
 *
 * Each selected user is claimed (flipped "deleted" → "purging") in the same
 * transaction that schedules its drain. The claim moves the user out of the
 * "deleted" bucket this index scans, so a later cron tick advances to the
 * next unclaimed users instead of re-selecting an in-flight one and
 * enqueuing a duplicate purgeUser chain. Convex schedules the drain
 * atomically with this commit, so a claimed user always has a worker.
 */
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
			// From here content goes, even if they sign back in mid-drain: a
			// device drops words it kept from before (#1008). A profile already
			// gone never holds up the sweep.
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

/**
 * Drain one deleted user's data, one bounded batch per invocation.
 *
 * The user doc is what makes this user reachable by `purge`, and the profile
 * id is what makes their sub-tables reachable at all. Both are deleted ONLY
 * once every sweep below came back under its batch size — otherwise we
 * reschedule and leave the trail intact. Deleting them early would strand
 * every remaining session (and its rawInput) in the database permanently.
 */
export const purgeUser = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		const user = await ctx.db.get("users", args.userId);
		if (!user) {
			return;
		}

		// Proceed only while this user is pending deletion. "purging" is the
		// sweep's claim on a drain we own; "deleted" covers a drain scheduled
		// before the claim step existed. Any other status means the grace
		// period reactivated the account (users.getOrCreate flips "deleted"
		// back to "active") — stop, their remaining data stays.
		if (user.accountStatus !== "deleted" && user.accountStatus !== "purging") {
			return;
		}

		const profileId = user.emotionalProfileId;

		// Each step drains one bounded batch and reports whether it was full.
		// `purgeSessions` also carries follow_up_cards / session_turns /
		// emotional_metadata / episodic entries with it (see sessionCascade.ts).
		const steps = [
			// First, while the chats' rows and check-ins still say what to
			// delete and collapse (#773). A no-op once done.
			eraseForDeletion,
			drainOutreach,
			drainChannelIdentities,
			drainLinkTokens,
			// Open talk holds, released while their sessions still say
			// whether the call connected.
			drainTalkHolds,
			drainSessions,
			drainEscalations,
			drainConsentRecords,
			drainNotifications,
			drainResonances,
			drainReports,
			drainFeedback,
			drainProductFeedback,
			drainQuotes,
			drainWaitlist,
			drainConversations,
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
			// Pieces and their audio (#1008), while the profile still holds
			// the credits an open hold goes back to.
			drainPieces,
			// Pack grants and refunds lose their owner, goodwill grants go,
			// once no hold is open to pay a refund still owed.
			drainCreditRecords,
			// Gifts given stay claimable, without their giver (#1024); gifts
			// claimed stay claimed, without their claimer (#1025). The giver's
			// name and note go, and their passed checks (#1026). Plus months
			// waiting for the claimer, or being granted, are forfeited (#1033).
			drainGiftsGiven,
			drainGiftsClaimed,
			drainGiftSignatureChecks,
			// The gift offers they were shown (#1035).
			drainGiftOffers,
			// What their memory calls cost (#1076); everyone's totals stay.
			drainMemoryCost,
			// What memory kept about them (#1078) and their do-not-record list.
			drainMemoryItems,
			// The memory profile built from them and its insights (#1083).
			drainMemoryProfile,
		];

		let hasMore = false;
		for (const step of steps) {
			if (await step(ctx, profileId)) {
				hasMore = true;
			}
		}

		// More to drain? Come back before touching profile/user.
		if (hasMore) {
			await ctx.scheduler.runAfter(0, internal.jobs.accountDeletion.purgeUser, {
				userId: args.userId,
			});
			return;
		}

		// Everything below happens exactly once, deleting the profile and user
		// rows last.
		await finalizePurge(ctx, profileId, user);
	},
	returns: v.null(),
});
