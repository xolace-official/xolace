import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { drainListenProgress } from "../audio/progress";
import { forgetDailyQuotePushHistory } from "../dailyQuotes/schedule";
import { purgeReplyEntries } from "../episodicMemory";
import { drainGiftOffers, drainGiftSignatureChecks } from "../gifts/erasure";
import { drainKeptQuestions } from "../keptQuestions/keep";
import { drainKitInstalls, drainUnsharedKits } from "../kits/erasure";
import { drainBlocksMade } from "../kits/makerBlocks";
import { drainKitNotices } from "../kits/notices";
import { drainKitReports } from "../kits/reportCases";
import { wipeLetters } from "../letters/erasure";
import { rankReplace } from "../lib/aggregates";
import { purgeSessions } from "../lib/sessionCascade";
import { drainMemoryCost } from "../memory/costLedger";
import { drainMemoryItems } from "../memory/items";
import { drainMemoryProfile } from "../memory/profileStore";
import { drainPromptStates } from "../monthlyEvents/prompt";
import { drainQuestionViews } from "../openingQuestions/pick";
import {
	drainInbound,
	drainOutreach,
	drainUnusedLinkTokens,
	eraseForWipe,
} from "../outreach/erasure";
import { drainPieces } from "../pieces/erasure";

const BATCH_SIZE = 100;

export const wipe = internalMutation({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) => {
		const { emotionalProfileId } = args;
		let hasMore = false;

		await eraseForWipe(ctx, emotionalProfileId);
		if (await drainOutreach(ctx, emotionalProfileId)) {
			hasMore = true;
		}
		if (await drainInbound(ctx, emotionalProfileId)) {
			hasMore = true;
		}
		await drainUnusedLinkTokens(ctx, emotionalProfileId);

		const sessions = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (sessions.length === BATCH_SIZE) {
			hasMore = true;
		}

		await purgeSessions(ctx, emotionalProfileId, sessions);

		const resonances = await ctx.db
			.query("reflection_resonances")
			.withIndex("by_profile_reflection", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (resonances.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const r of resonances) {
			await ctx.db.delete("reflection_resonances", r._id);
		}

		const notifications = await ctx.db
			.query("notification_log")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (notifications.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const n of notifications) {
			await ctx.db.delete("notification_log", n._id);
		}

		const quotes = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (quotes.length === BATCH_SIZE) {
			hasMore = true;
		}
		await purgeReplyEntries(
			ctx,
			emotionalProfileId,
			quotes.filter((q) => q.reply !== undefined).map((q) => q._id)
		);
		for (const q of quotes) {
			await ctx.db.delete("daily_quotes", q._id);
		}
		await forgetDailyQuotePushHistory(ctx, emotionalProfileId);

		const reads = await ctx.db
			.query("library_reads")
			.withIndex("by_emotionalProfileId_and_entryId", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (reads.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const r of reads) {
			await ctx.db.delete("library_reads", r._id);
		}

		if (await drainListenProgress(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainPromptStates(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainQuestionViews(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainKeptQuestions(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await wipeLetters(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainPieces(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainGiftSignatureChecks(ctx, emotionalProfileId)) {
			hasMore = true;
		}
		if (await drainGiftOffers(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainMemoryCost(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainUnsharedKits(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainKitNotices(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainKitReports(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// Not the ones on them: their kits stay on the shelf.
		if (await drainBlocksMade(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// Every kit they added, through uninstall's purge; memory's drain leaves
		// kit tools to it. The only step here that paginates (a kit purge batch):
		// Convex allows one paginated query per function.
		if (await drainKitInstalls(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainMemoryItems(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		if (await drainMemoryProfile(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		const activity = await ctx.db
			.query("activity_log")
			.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (activity.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const a of activity) {
			await ctx.db.delete("activity_log", a._id);
		}

		const frozen = await ctx.db
			.query("frozen_days")
			.withIndex("by_emotionalProfileId_and_dayKey", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (frozen.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const f of frozen) {
			await ctx.db.delete("frozen_days", f._id);
		}

		const stretches = await ctx.db
			.query("compounding_stretches")
			.withIndex("by_emotionalProfileId_and_endedAt", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (stretches.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const s of stretches) {
			await ctx.db.delete("compounding_stretches", s._id);
		}

		const insights = await ctx.db
			.query("steadiness_insights")
			.withIndex("by_emotionalProfileId_and_oldestCitedAt", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (insights.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const i of insights) {
			await ctx.db.delete("steadiness_insights", i._id);
		}

		const escalations = await ctx.db
			.query("escalation_events")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (escalations.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const e of escalations) {
			await ctx.db.patch("escalation_events", e._id, {
				chatConversationId: undefined,
				emotionalProfileId: undefined,
			});
		}

		if (!hasMore) {
			await ctx.scheduler.runAfter(0, internal.followUps.purgeForProfile, {
				emotionalProfileId,
			});
			await ctx.scheduler.runAfter(0, internal.gifts.erasure.unsignGiftsGiven, {
				profileId: emotionalProfileId,
			});
		}

		const semanticVersions = await ctx.db
			.query("semantic_profiles")
			.withIndex("by_profile_version", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);
		if (semanticVersions.length === BATCH_SIZE) {
			hasMore = true;
		}
		for (const version of semanticVersions) {
			await ctx.db.delete("semantic_profiles", version._id);
		}

		const intake = await ctx.db
			.query("intake_responses")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.unique();
		if (intake) {
			await ctx.db.delete("intake_responses", intake._id);
		}

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.unique();
		if (
			preferences &&
			(preferences.preferredName ||
				preferences.talkNameAsked ||
				preferences.exploreHiddenContinue)
		) {
			await ctx.db.patch("preferences", preferences._id, {
				exploreHiddenContinue: undefined,
				preferredName: undefined,
				talkNameAsked: undefined,
			});
		}

		if (!hasMore) {
			const profileBeforeReset = await ctx.db.get(
				"emotional_profiles",
				emotionalProfileId
			);
			await ctx.db.patch("emotional_profiles", emotionalProfileId, {
				averageSessionDuration: undefined,
				brokenStreak: undefined,
				currentSemanticProfileId: undefined,
				currentStreak: 0,
				dataWipeInProgress: undefined,
				dominantEmotionTags: [],
				firstSessionAt: undefined,
				freezeAckedDay: undefined,
				lastConsolidationAt: undefined,
				lastSessionAt: undefined,
				savedQuoteCount: 0,
				sessionCount: 0,
				streakFreezes: undefined,
				streakRevivedDay: undefined,
				streakSavers: undefined,
				typicalUsagePattern: undefined,
				unlockedDomains: undefined,
				updatedAt: Date.now(),
			});
			if (profileBeforeReset) {
				await rankReplace(ctx, profileBeforeReset);
			}
		}

		if (hasMore) {
			await ctx.scheduler.runAfter(0, internal.jobs.dataWipe.wipe, {
				emotionalProfileId,
			});
		}
	},
});
