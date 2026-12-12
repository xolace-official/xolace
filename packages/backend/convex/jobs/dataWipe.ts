import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { drainListenProgress } from "../audio/progress";
import { forgetDailyQuotePushHistory } from "../dailyQuotes/schedule";
import { purgeReplyEntries } from "../episodicMemory";
import { drainGiftOffers, drainGiftSignatureChecks } from "../gifts/erasure";
import { wipeLetters } from "../letters/erasure";
import { rankReplace } from "../lib/aggregates";
import { purgeSessions } from "../lib/sessionCascade";
import { drainMemoryCost } from "../memory/costLedger";
import { drainMemoryItems } from "../memory/items";
import { drainMemoryProfile } from "../memory/profileStore";
import { drainPromptStates } from "../monthlyEvents/prompt";
import {
	drainInbound,
	drainOutreach,
	drainUnusedLinkTokens,
	eraseForWipe,
} from "../outreach/erasure";
import { drainPieces } from "../pieces/erasure";

const BATCH_SIZE = 100;

/**
 * Wipe user content data while preserving the account, profile shell,
 * preferences, and consent records.
 *
 * Deletes: sessions, emotional_metadata, session_turns,
 *          reflection_resonances, notification_log, library_reads,
 *          listen_progress,
 *          monthly_event_states, activity_log,
 *          frozen_days, compounding_stretches, steadiness_insights, outreach,
 *          the letters they sent and received (letters/erasure.ts),
 *          their pieces and the pieces' audio in R2, a piece still on its
 *          way giving its credit hold back (pieces/erasure.ts, #1008),
 *          outreach_deliveries, the email_channel_states row (#916), the
 *          linked chats' inbound_events, an unused channel_link_tokens row,
 *          and the bot's last 48 h of Telegram messages (#773), the
 *          gift_signature_checks they passed and the name and note on the
 *          gifts they gave that aren't claimed (gifts/erasure.ts, #1033),
 *          and the gift_offers they were shown (#1035), and their memory
 *          cost ledger rows (memory_cost_events, memory_cost_months; #1076)
 * Anonymizes: escalation_events (strip profileId for safety audit)
 * Resets: emotional_profile counters, the companion's preferred name, the
 *         Continue cards removed from Explore (`exploreHiddenContinue`)
 * Keeps: gifts given and claimed, their credits and Plus months (#1033);
 *        channel_identities (the link, its chat history and reflection
 *        window cleared) and their consent rows (#773); user_achievements, spark_spends, both spark counters, daysShowedUp,
 *        lastShowedUpDay and achievementsBackfilledAt — they record showing up,
 *        not what was said (#685, #694); age_declarations, keyed on the user
 *        and never reached from here, so a wipe can't restate an age past a
 *        gate (#716)
 *
 * Processes in batches and self-reschedules if more remain.
 */
export const wipe = internalMutation({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) => {
		const { emotionalProfileId } = args;
		let hasMore = false;

		// ── Outreach and linked chats (#773) ─────────────────────────
		// First, while the check-ins still exist to collapse. A no-op once done.
		await eraseForWipe(ctx, emotionalProfileId);
		if (await drainOutreach(ctx, emotionalProfileId)) {
			hasMore = true;
		}
		if (await drainInbound(ctx, emotionalProfileId)) {
			hasMore = true;
		}
		await drainUnusedLinkTokens(ctx, emotionalProfileId);

		// ── Delete sessions + associated data ────────────────────────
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

		// ── Delete reflection resonances ─────────────────────────────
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

		// ── Delete notification log ──────────────────────────────────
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

		// ── Delete daily quotes ──────────────────────────────────────
		// Session-derived quotes are distilled from the words being wiped.
		const quotes = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.take(BATCH_SIZE);

		if (quotes.length === BATCH_SIZE) {
			hasMore = true;
		}
		// A reply's embedding must not outlive the row it came from — this loop
		// touches no vector on its own (ADR 0007). Only replied rows have a key:
		// most of a batch is untouched quotes, and a cleared reply already purged.
		await purgeReplyEntries(
			ctx,
			emotionalProfileId,
			quotes.filter((q) => q.reply !== undefined).map((q) => q._id)
		);
		for (const q of quotes) {
			await ctx.db.delete("daily_quotes", q._id);
		}
		// The push's backoff points at quotes just deleted and records what was
		// opened: it starts over. The setting itself is a preference, and stays.
		await forgetDailyQuotePushHistory(ctx, emotionalProfileId);

		// ── Delete Library reads ─────────────────────────────────────
		// Private rows only; the public totals stay up (ADR 0016).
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

		// ── Delete listening positions (B6) ──────────────────────────
		// Where they are in each track: history, like the reads above.
		if (await drainListenProgress(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Delete monthly prompt choices (B2) ───────────────────────
		// What they chose on a month's prompt is theirs too. The current
		// month's prompt waits for them again.
		if (await drainPromptStates(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Letters (B12, decision B) ────────────────────────────────
		// What they sent and received; the opt-in and day cap stay.
		if (await wipeLetters(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Pieces (#1008) ───────────────────────────────────────────
		// Every piece they made, with its audio. Credits aren't content: a
		// piece still on its way gives its hold back.
		if (await drainPieces(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Gifts given (#1033) ──────────────────────────────────────
		// The words they checked before paying go; the name and note on
		// their gifts no one has claimed go on the last pass (below). Gifts
		// given or claimed stay: purchases, not content.
		if (await drainGiftSignatureChecks(ctx, emotionalProfileId)) {
			hasMore = true;
		}
		// The gift offers they were shown, and passed (#1035).
		if (await drainGiftOffers(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Memory cost ledger (#1076) ───────────────────────────────
		// What their memory calls cost, per call and per month. Everyone's
		// totals stay: they are not about anyone.
		if (await drainMemoryCost(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Memory items (#1078) ─────────────────────────────────────
		// What memory kept about them, with its lane entries, the queue and
		// their do-not-record list. Items resting on a session went with it
		// above; this takes the rest.
		if (await drainMemoryItems(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Memory profile (#1083) ───────────────────────────────────
		// The memory profile built from their items, its place in the build
		// queue and their signature insights.
		if (await drainMemoryProfile(ctx, emotionalProfileId)) {
			hasMore = true;
		}

		// ── Delete activity log ──────────────────────────────────────
		// When they showed up is their data too. Left behind, a surviving row for
		// today would also hold the reset streak at "same day" instead of 1.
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

		// Frozen days go with the log they bridged.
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

		// ── Delete compounding stretches ─────────────────────────────
		// Open and closed alike: a wipe forgets every stretch (ADR 0020).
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

		// ── Delete steadiness insights (#525) ────────────────────────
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

		// ── Anonymize escalation events ──────────────────────────────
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
				emotionalProfileId: undefined,
			});
		}

		// ── Cancel + purge follow-up cards (and their live workflows) ─
		// Only on the final batch, since the dedicated purge is itself bounded.
		if (!hasMore) {
			await ctx.scheduler.runAfter(0, internal.followUps.purgeForProfile, {
				emotionalProfileId,
			});
			// Pages through their gifts given on its own: the rows stay.
			await ctx.scheduler.runAfter(0, internal.gifts.erasure.unsignGiftsGiven, {
				profileId: emotionalProfileId,
			});
		}

		// ── Delete semantic profile versions (all of them) ───────────
		// The AI's narrative understanding is memory; a wipe erases it.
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

		// ── Delete the intake row ────────────────────────────────────
		// Answers about how someone copes and what they're carrying cannot
		// survive "wipe my data". `onboardingComplete` stays true on the
		// surviving profile on purpose — the flag and the answers have
		// different lifetimes (CONTEXT.md, "Intake, and the two onboardings").
		const intake = await ctx.db
			.query("intake_responses")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.unique();
		if (intake) {
			await ctx.db.delete("intake_responses", intake._id);
		}

		// ── Forget the companion's private name for them (#602) ──────
		// The next talk asks again. And the Continue cards they removed from
		// Explore (B7): each names something they listened to or read, the
		// history `library_reads` above already goes with. The rest of
		// preferences are choices, not history, and stay (including
		// `exploreUsesSessions`, which is a consent).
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

		// ── Reset emotional profile counters ─────────────────────────
		// Only reset on the final batch (no more sessions to delete)
		if (!hasMore) {
			// Read before the patch — the percentile aggregate needs the old
			// sessionCount to find and move this profile's key.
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
				// every daily_quotes row for this profile was deleted above, saved ones included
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

		// ── Self-reschedule if more data remains ─────────────────────
		if (hasMore) {
			await ctx.scheduler.runAfter(0, internal.jobs.dataWipe.wipe, {
				emotionalProfileId,
			});
		}
	},
});
