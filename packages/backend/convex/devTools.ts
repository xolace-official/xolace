/**
 * Dev-only helpers for manual testing. Every function is gated on the
 * DEV_TOOLS_ENABLED env var so these are inert on production — set it
 * with `bunx convex env set DEV_TOOLS_ENABLED true` on the dev deployment.
 */

import type { WorkflowId } from "@convex-dev/workflow";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
} from "./_generated/server";
import { awardAchievement } from "./achievements/award";
import { backfillProfile } from "./achievements/backfill";
import type { AchievementId } from "./achievements/catalog";
import { deleteResponsesForCard } from "./followUpResponses";
import { workflow } from "./followUps";
import { resolveCardCore } from "./followUps/resolve";
import { findIntake } from "./intake/save";
import { rankReplace, reflectionRank } from "./lib/aggregates";
import { requireAuth } from "./lib/auth";
import { INTAKE_V2_VERSION } from "./lib/validators";
import { migrations } from "./migrations";
import { collapseCard } from "./outreach/telegram/checkIn";
import { localDayKey, shiftDayKey } from "./streaks/activityLog";

export function assertDevToolsEnabled() {
	if (process.env.DEV_TOOLS_ENABLED !== "true") {
		throw new Error("Dev tools are disabled on this deployment");
	}
}

/**
 * Force the caller's streak for testing the streak calendar reveal.
 * `bump` adds a day (simulates a new calendar day without waiting);
 * `reset` puts the profile back to day 1.
 *
 * Streak is denormalized on emotional_profiles — deleting session rows
 * never recomputes it, which is why this mutation exists.
 */
export const setStreak = mutation({
	args: { mode: v.union(v.literal("bump"), v.literal("reset")) },
	handler: async (ctx, args) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);

		const newStreak = args.mode === "bump" ? profile.currentStreak + 1 : 1;
		await ctx.db.patch("emotional_profiles", profile._id, {
			currentStreak: newStreak,
			// Keep the user in the "active" variant (streak window is 48h)
			lastSessionAt: Date.now(),
			// computeUserVariant needs sessionCount > 0 to show the calendar
			sessionCount: Math.max(profile.sessionCount, 1),
		});
		// sessionCount can move 0→1 here — keep the percentile aggregate in step.
		await rankReplace(ctx, profile);
		return newStreak;
	},
	returns: v.number(),
});

/**
 * Wipe and rebuild the reflectionRank aggregate from the table. The repair for
 * drift flagged by jobs/rankAudit — e.g. the key-0 orphans that pre-fix
 * setStreak runs left on dev. Safe against live writes: the clear commits with
 * this mutation, the backfill runs after it in batches, and a session completed
 * in between lands via replaceOrInsert and is then skipped by the backfill's
 * insertIfDoesNotExist.
 *
 *   bunx convex run devTools:rebuildReflectionRank
 *
 * Verify afterwards (once the backfill finishes) with jobs/rankAudit:audit.
 */
export const rebuildReflectionRank = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		await reflectionRank.clear(ctx);
		// cursor: null restarts from the beginning even if a previous run completed.
		await migrations.runOne(ctx, internal.migrations.backfillReflectionRank, {
			cursor: null,
		});
		return null;
	},
	returns: v.null(),
});

const SEED_SESSION_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A completed session two days old, for a caller who has none (a fresh
 * `e2e-sign-in?reset=1` user), so a seeded card has something to ask about.
 */
function insertSeedSession(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
) {
	const at = Date.now() - SEED_SESSION_AGE_MS;
	return ctx.db.insert("sessions", {
		completedAt: at,
		confirmationState: "confirmed",
		createdAt: at,
		emotionalProfileId,
		entryType: "open_prompt",
		kept: true,
		state: "completed",
		updatedAt: at,
	});
}

/**
 * The caller's newest session (a seeded one when they have none) for a seeded
 * card, with their active cards cleared so QA always shows exactly that one.
 */
async function clearForSeedCard(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<Id<"sessions">> {
	const sessionId =
		(
			await ctx.db
				.query("sessions")
				.withIndex("by_profile_time", (q) =>
					q.eq("emotionalProfileId", profileId)
				)
				.order("desc")
				.first()
		)?._id ?? (await insertSeedSession(ctx, profileId));
	for (const status of ["pending", "ready", "shown"] as const) {
		const existing = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", profileId).eq("status", status)
			)
			.collect();
		for (const c of existing) {
			await deleteResponsesForCard(ctx, c._id);
			await ctx.db.delete("follow_up_cards", c._id);
		}
	}
	return sessionId;
}

/**
 * Seed a `ready` follow-up card for the caller so the check-in sheet can be
 * QA'd in the simulator without waiting for a real workflow ladder. Clears any
 * existing active cards first for a clean run. The workflowId is a placeholder
 * (the read path — sheet render, markShown, resolve — never touches it). A
 * caller with no session gets a seeded one to attach the card to.
 */
export const seedFollowUpCard = mutation({
	args: {
		cardText: v.optional(v.string()),
		escalationDerived: v.optional(v.boolean()),
		tier: v.union(
			v.literal("acute"),
			v.literal("elevated"),
			v.literal("standard")
		),
	},
	handler: async (ctx, args) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);

		const sessionId = await clearForSeedCard(ctx, profile._id);

		const defaultText =
			args.tier === "acute"
				? "Just checking in on you. We're here, no rush."
				: "A couple of days ago you let something heavy out here. How's it sitting now?";

		return await ctx.db.insert("follow_up_cards", {
			cardText: args.cardText ?? defaultText,
			createdAt: Date.now(),
			emotionalProfileId: profile._id,
			escalationDerived: args.escalationDerived ?? args.tier === "acute",
			readyAt: Date.now(),
			sessionId,
			status: "ready",
			tier: args.tier,
			workflowId: `qa-seed-${Date.now()}` as WorkflowId,
		});
	},
	returns: v.id("follow_up_cards"),
});

/**
 * Cancel + retire any stuck follow-up cards for the caller. Use this to clear
 * the deadlocked workflow/card left behind by the old `Promise.race` cadence:
 * it cancels each active card's workflow (no-op for qa-seed placeholders and
 * already-terminal workflows), marks the card `expired`, and clears the
 * `followUpWorkflowId` pin on the linked session so a fresh follow-up can start.
 * Returns the number of cards retired.
 */
export const cleanupStuckFollowUps = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);

		let retired = 0;
		for (const status of ["pending", "ready", "shown"] as const) {
			const cards = await ctx.db
				.query("follow_up_cards")
				.withIndex("by_profile_status", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("status", status)
				)
				.collect();

			for (const card of cards) {
				try {
					await workflow.cancel(ctx, card.workflowId);
				} catch {
					// Placeholder workflowId or already-terminal workflow — nothing to do.
				}
				await ctx.db.patch("follow_up_cards", card._id, { status: "expired" });
				await collapseCard(ctx, card._id);

				// Unpin the session so getStartContext won't treat it as already-started.
				const session = await ctx.db.get("sessions", card.sessionId);
				if (session?.followUpWorkflowId) {
					await ctx.db.patch("sessions", card.sessionId, {
						followUpWorkflowId: undefined,
					});
				}
				retired += 1;
			}
		}
		return retired;
	},
	returns: v.number(),
});

/**
 * Seed a published xolacer so the Connect roster has something in it.
 * Takes an explicit user id (rather than requireAuth) so it can promote a
 * *different* test account than the one signed into the simulator — which is
 * exactly why it's `internalMutation`: an unauthenticated, public function
 * that flips `isXolacer` on an arbitrary user would be an impersonation
 * hole the moment DEV_TOOLS_ENABLED reached a real deployment.
 *
 *   bunx convex run devTools:seedXolacer '{"userId":"...","displayName":"Maya","bio":"..."}'
 */
export const seedXolacer = internalMutation({
	args: {
		bio: v.string(),
		displayName: v.string(),
		photoUrl: v.optional(v.string()),
		userId: v.id("users"),
	},
	handler: async (ctx, args) => {
		assertDevToolsEnabled();

		const user = await ctx.db.get("users", args.userId);
		if (!user) {
			throw new Error("No such user");
		}
		await ctx.db.patch("users", user._id, { isXolacer: true });

		const emotionalProfileId = user.emotionalProfileId;
		const existing = await ctx.db
			.query("xolacer_profiles")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.unique();

		const fields = {
			active: true,
			bio: args.bio,
			complete: true,
			displayName: args.displayName,
			photoUrl: args.photoUrl,
			updatedAt: Date.now(),
		};

		await ctx.scheduler.runAfter(0, internal.ai.xolacers.embed.indexXolacer, {
			emotionalProfileId,
		});
		if (existing) {
			await ctx.db.patch("xolacer_profiles", existing._id, fields);
			return emotionalProfileId;
		}
		await ctx.db.insert("xolacer_profiles", {
			createdAt: Date.now(),
			emotionalProfileId,
			...fields,
		});
		return emotionalProfileId;
	},
	returns: v.id("emotional_profiles"),
});

/**
 * Put the caller back at the start of intake.
 *
 * `onboardingComplete` is the root layout's guard, so flipping it false is the
 * whole trick — the next render mounts `(intake)` again. The answers row is
 * left alone: `intake.complete` overwrites it by profile, and keeping it means
 * a replay exercises the update path rather than only the insert.
 */
export const resetIntake = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		await ctx.db.patch("emotional_profiles", profile._id, {
			onboardingComplete: false,
			updatedAt: Date.now(),
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Clear the caller's deferred intake answers (#711, #712) so each question v2 moved out
 * of the intake is asked again where it lives now. v2 rows only: a v1 row answered
 * them up front, and clearing them would leave a row no real user can have.
 */
export const clearDeferredAnswers = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const intake = await findIntake(ctx, profile._id);
		if (intake?.intakeVersion !== INTAKE_V2_VERSION) {
			throw new ConvexError({
				code: "not_v2_intake",
				message: "Only a v2 intake defers questions; replay intake on v2 first",
			});
		}
		await ctx.db.patch("intake_responses", intake._id, {
			acquisitionSource: undefined,
			ageBracket: undefined,
			copingStyle: undefined,
			seriesSeen: undefined,
			seriesWantInApp: undefined,
			supportFrequency: undefined,
		});
		return null;
	},
	returns: v.null(),
});

/** Well past what one account holds: one row until corrections ship. */
const MAX_AGE_DECLARATIONS = 100;

/**
 * Delete the caller's age declarations (#716) so the date-of-birth gate before a
 * Xolacer chat asks again, and a different date can be tried. The one way a
 * declaration is ever removed short of account deletion, which is why it is a
 * dev tool and nothing more.
 */
export const clearAgeDeclarations = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { user } = await requireAuth(ctx);
		const declarations = await ctx.db
			.query("age_declarations")
			.withIndex("by_user_declared", (q) => q.eq("userId", user._id))
			.take(MAX_AGE_DECLARATIONS);
		for (const declaration of declarations) {
			await ctx.db.delete("age_declarations", declaration._id);
		}
		return null;
	},
	returns: v.null(),
});

/** Two badges, so a replay shows the Next button and the dots. */
const UNLOCK_REPLAY: readonly AchievementId[] = ["joined", "first-session"];

/**
 * Arm the badge unlock moment (#693) for the caller with Joined and First
 * session: earns whichever they lack and swaps in a fresh unseen row for
 * the rest, live even if it was backfilled. A dev
 * account from before the backfill (#686) is backfilled first, since awards
 * stay quiet until then; a bare stamp would make the migration skip it and
 * lose everything else it earned.
 */
export const seedBadgeUnlock = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		await backfillProfile(ctx, profile);
		for (const achievementId of UNLOCK_REPLAY) {
			const row = await ctx.db
				.query("user_achievements")
				.withIndex("by_emotionalProfileId_and_achievementId", (q) =>
					q
						.eq("emotionalProfileId", profile._id)
						.eq("achievementId", achievementId)
				)
				.unique();
			if (row) {
				// A fresh row, not a cleared seenAt: the app skips ids it already
				// opened this run. Sparks were credited once and aren't again.
				const { _creationTime, _id, seenAt, ...fields } = row;
				await ctx.db.delete("user_achievements", _id);
				await ctx.db.insert("user_achievements", {
					...fields,
					earnedAt: Date.now(),
					source: "live",
				});
			} else {
				await awardAchievement(ctx, profile._id, achievementId);
			}
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Run the achievements backfill (#701) again for one profile, stamped or
 * not: it only adds what's missing and moves quiet rows to earlier dates, so it
 * repairs an account the migration skipped because something stamped it first.
 *   bunx convex run devTools:rerunBackfill '{"emotionalProfileId":"..."}'
 */
export const rerunBackfill = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		assertDevToolsEnabled();
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			throw new Error("No such profile");
		}
		await backfillProfile(ctx, {
			...profile,
			achievementsBackfilledAt: undefined,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Seed an active kindling on a completed session so the kindling screen
 * (#333) can be exercised without a qualifying Plus session. Archives any
 * active one first, like the real writer does.
 *   bunx convex run devTools:seedKindling '{"sessionId":"..."}'
 */
export const seedKindling = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		assertDevToolsEnabled();
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			throw new Error("No such session");
		}
		const emotionalProfileId = session.emotionalProfileId;

		const previous = await ctx.db
			.query("paths")
			.withIndex("by_profile_and_status", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId).eq("status", "active")
			)
			.take(10);
		for (const p of previous) {
			await ctx.db.patch("paths", p._id, { status: "replaced" });
		}

		const pathId = await ctx.db.insert("paths", {
			emotionalProfileId,
			generatedAt: Date.now(),
			model: "qa-seed",
			modelVersion: "qa-seed",
			sessionId: session._id,
			status: "active",
		});
		const track = await ctx.db.query("audio_tracks").first();
		const twigs = [
			{
				actionType: "breathing",
				order: 1,
				params: { exercise: "sit-with-this" },
				why: "You said it was hard to catch your breath. Take a few slow rounds here.",
			},
			...(track
				? [
						{
							actionType: track.topic,
							order: 2,
							params: { slug: track.slug },
							why: "The quiet came up more than once. Here's something soft to fill it.",
						},
					]
				: []),
			{
				actionType: "xolacer",
				order: 3,
				params: { specialty: "burnout" },
				why: "Feeling alone kept coming up. A xolacer who's felt the same is around.",
			},
			{
				actionType: "try_brisk_walk",
				order: 4,
				params: { exercise: "try_brisk_walk" },
				why: "You said you'd felt stuck indoors all week, so this one happens outside.",
			},
		];
		for (const t of twigs) {
			await ctx.db.insert("path_steps", { pathId, ...t, state: "pending" });
		}
		return pathId;
	},
	returns: v.id("paths"),
});

/**
 * Stage a revivable break (#437): a `streak`-day run whose last covered day
 * was two local days ago, no freezes to bridge the miss, one streak saver on
 * hand (pass `savers: 0` to see the silent reset). Deletes the profile's activity_log and frozen_days rows from yesterday
 * on, so the missed day is really missed.
 *   bunx convex run devTools:seedRevive '{"emotionalProfileId":"...","streak":5}'
 */
export const seedRevive = internalMutation({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		savers: v.optional(v.number()),
		streak: v.number(),
	},
	handler: async (ctx, args) => {
		assertDevToolsEnabled();
		const profileId = args.emotionalProfileId;
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
			.unique();
		const yesterday = shiftDayKey(
			localDayKey(Date.now(), preferences?.notifications.timezone ?? "UTC"),
			-1
		);

		const logs = await ctx.db
			.query("activity_log")
			.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
				q.eq("emotionalProfileId", profileId).gte("dayKey", yesterday)
			)
			.take(50);
		const frozen = await ctx.db
			.query("frozen_days")
			.withIndex("by_emotionalProfileId_and_dayKey", (q) =>
				q.eq("emotionalProfileId", profileId).gte("dayKey", yesterday)
			)
			.take(50);
		for (const row of logs) {
			await ctx.db.delete("activity_log", row._id);
		}
		for (const row of frozen) {
			await ctx.db.delete("frozen_days", row._id);
		}
		// The run's last covered day is the day before the miss. Acked, so the
		// streak-held screen (#436) doesn't claim it.
		const lastCovered = shiftDayKey(yesterday, -1);
		const covered = await ctx.db
			.query("frozen_days")
			.withIndex("by_emotionalProfileId_and_dayKey", (q) =>
				q.eq("emotionalProfileId", profileId).eq("dayKey", lastCovered)
			)
			.first();
		if (!covered) {
			await ctx.db.insert("frozen_days", {
				createdAt: Date.now(),
				dayKey: lastCovered,
				emotionalProfileId: profileId,
			});
		}

		await ctx.db.patch("emotional_profiles", profileId, {
			brokenStreak: undefined,
			currentStreak: args.streak,
			freezeAckedDay: lastCovered,
			streakFreezes: 0,
			streakRevivedDay: undefined,
			streakSavers: args.savers ?? 1,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Memory items for the What Xolace remembers screen (#1080), without a session
 * or a model: one thing they told Xolace and one guess waiting for a check.
 * Nothing is embedded, so recall's item lane never sees them; the screen does.
 */
export const seedMemoryItems = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		const base = {
			createdAt: now,
			emotionalProfileId: profile._id,
			importance: 0.6,
			lastSeenAt: now,
			latest: true,
			sightings: 1,
			source: { kind: "user" as const },
			version: 1,
		};
		await ctx.db.insert("memory_items", {
			...base,
			origin: "stated",
			quote: "My brother Kofi lives in Accra",
			status: "confirmed",
			text: "Their brother Kofi lives in Accra.",
			type: "person",
		});
		await ctx.db.insert("memory_items", {
			...base,
			origin: "inferred",
			status: "suggested",
			text: "A walk before bed seems to help them settle.",
			type: "preference",
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Seed a ready tool check-in (#1108), for QA and the E2E flow: two tools they
 * told, the one it asks about ("your walk round the block") and one more its
 * next step offers when that didn't help ("the box breathing"). Not embedded:
 * the next step ranks them by weight.
 */
export const seedToolCheckIn = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		return await insertToolCheckIn(ctx, profile._id);
	},
	returns: v.id("follow_up_cards"),
});

/**
 * Seed the tool check-in above as already answered on Telegram, Not this
 * time (#1112), for QA and the E2E flow of the link Telegram's reply carries:
 * `xolace://check-in?cardId=…&answered=1&from=telegram` opens it on its next
 * step (the box breathing), never asking again.
 */
export const seedAnsweredToolCheckIn = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const cardId = await insertToolCheckIn(ctx, profile._id);
		await resolveCardCore(ctx, {
			anchorAnswer: "not_this_time",
			cardId,
			profileId: profile._id,
			response: "still_here",
			source: "telegram",
		});
		return cardId;
	},
	returns: v.id("follow_up_cards"),
});

async function insertToolCheckIn(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<Id<"follow_up_cards">> {
	const sessionId = await clearForSeedCard(ctx, profileId);
	const now = Date.now();
	const base = {
		createdAt: now,
		emotionalProfileId: profileId,
		lastSeenAt: now,
		latest: true,
		origin: "stated" as const,
		sightings: 1,
		source: { kind: "user" as const },
		status: "confirmed" as const,
		type: "tool" as const,
		usedAt: now,
		version: 1,
	};
	const walk = await ctx.db.insert("memory_items", {
		...base,
		importance: 0.6,
		quote: "Going round the block clears my head",
		text: "A walk round the block helps them when work piles up.",
		tool: {
			howToTell: "your head feels clearer",
			name: "your walk round the block",
			steps: ["Put your shoes on", "Walk to the corner and back"],
			whenToUse: "when work piles up",
		},
	});
	await ctx.db.insert("memory_items", {
		...base,
		importance: 0.5,
		quote: "Breathing in fours slows me down",
		text: "Box breathing helps them slow down when they panic.",
		tool: {
			howToTell: "your breathing slows and your shoulders come down",
			name: "the box breathing",
			steps: [
				"Breathe in for four",
				"Hold for four",
				"Breathe out for four",
				"Hold for four, then go again",
			],
			whenToUse: "when your chest gets tight",
		},
	});
	return await ctx.db.insert("follow_up_cards", {
		anchorItemId: walk,
		anchorKind: "tool",
		anchorQuestion: "Did your walk round the block help?",
		cardText:
			"A couple of days ago you let something heavy out here. How's it sitting now?",
		createdAt: now,
		emotionalProfileId: profileId,
		escalationDerived: false,
		readyAt: now,
		sessionId,
		status: "ready",
		tier: "standard",
		workflowId: `qa-seed-${now}` as WorkflowId,
	});
}

/**
 * Seed a `ready` check-in about a told job interview whose day is over,
 * so it asks the after version ("How did your job interview go?"), plus two
 * told, named tools for What helped? to offer after It went well (#1109).
 * The tools are not embedded: What helped? ranks them by weight, the walk
 * first.
 */
export const seedEventCheckIn = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const sessionId = await clearForSeedCard(ctx, profile._id);
		const now = Date.now();
		// Two days back in UTC: over in every time zone, so it asks the after.
		const day = new Date(now - 2 * DAY_MS).toISOString().slice(0, 10);
		const base = {
			createdAt: now,
			emotionalProfileId: profile._id,
			lastSeenAt: now,
			latest: true,
			origin: "stated" as const,
			sightings: 1,
			source: { kind: "user" as const },
			status: "confirmed" as const,
			version: 1,
		};
		const interview = await ctx.db.insert("memory_items", {
			...base,
			event: { date: day, name: "your job interview" },
			expiresAt: now + 2 * DAY_MS,
			importance: 0.8,
			quote: "My job interview is tomorrow",
			text: "They had a job interview.",
			type: "upcoming_event",
		});
		await ctx.db.insert("memory_items", {
			...base,
			importance: 0.6,
			quote: "Going round the block clears my head",
			text: "A walk round the block helps them when work piles up.",
			tool: {
				howToTell: "your head feels clearer",
				name: "your walk round the block",
				steps: ["Put your shoes on", "Walk to the corner and back"],
				whenToUse: "when work piles up",
			},
			type: "tool",
		});
		await ctx.db.insert("memory_items", {
			...base,
			importance: 0.5,
			quote: "Breathing in fours slows me down",
			text: "Box breathing helps them slow down when they panic.",
			tool: {
				howToTell: "your breathing slows and your shoulders come down",
				name: "the box breathing",
				steps: ["Breathe in for four", "Hold for four", "Breathe out for four"],
				whenToUse: "when your chest gets tight",
			},
			type: "tool",
		});
		return await ctx.db.insert("follow_up_cards", {
			anchorDate: day,
			anchorItemId: interview,
			anchorKind: "event",
			anchorQuestion: "How are you feeling about your job interview?",
			anchorQuestionAfter: "How did your job interview go?",
			cardText:
				"A couple of days ago you let something heavy out here. How's it sitting now?",
			createdAt: now,
			emotionalProfileId: profile._id,
			escalationDerived: false,
			readyAt: now,
			sessionId,
			status: "ready",
			tier: "standard",
			workflowId: `qa-seed-${now}` as WorkflowId,
		});
	},
	returns: v.id("follow_up_cards"),
});
