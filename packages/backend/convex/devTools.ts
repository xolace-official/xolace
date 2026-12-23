import type { WorkflowId } from "@convex-dev/workflow";
import { ConvexError, v } from "convex/values";
import { api, internal } from "./_generated/api";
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
import { workflow } from "./followUps/cadence";
import { sessionOfCard } from "./followUps/cardSession";
import { openEventCheckInCard } from "./followUps/eventCheckIn";
import { resolveCardCore } from "./followUps/resolve";
import { findIntake } from "./intake/save";
import { endExperiment } from "./kits/experimentCard";
import { openExperiment } from "./kits/stressExperiment";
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
 * Force the caller's streak. `bump` adds a day; `reset` puts the profile
 * back to day 1.
 */
export const setStreak = mutation({
	args: { mode: v.union(v.literal("bump"), v.literal("reset")) },
	handler: async (ctx, args) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);

		const newStreak = args.mode === "bump" ? profile.currentStreak + 1 : 1;
		await ctx.db.patch("emotional_profiles", profile._id, {
			currentStreak: newStreak,
			lastSessionAt: Date.now(),
			sessionCount: Math.max(profile.sessionCount, 1),
		});
		await rankReplace(ctx, profile);
		return newStreak;
	},
	returns: v.number(),
});

/**
 * Wipe and rebuild the reflectionRank aggregate from the table. Safe against
 * live writes.
 */
export const rebuildReflectionRank = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		await reflectionRank.clear(ctx);
		await migrations.runOne(ctx, internal.migrations.backfillReflectionRank, {
			cursor: null,
		});
		return null;
	},
	returns: v.null(),
});

const SEED_SESSION_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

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
 * Seed a `ready` follow-up card for the caller. Clears any existing active
 * cards first. A caller with no session gets a seeded one to attach the card
 * to.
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
 * Cancel + retire any stuck follow-up cards for the caller. Returns the number
 * of cards retired.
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
				if (card.workflowId) {
					try {
						await workflow.cancel(ctx, card.workflowId);
					} catch {
						// Placeholder workflowId or already-terminal workflow — nothing to do.
					}
				}
				await ctx.db.patch("follow_up_cards", card._id, { status: "expired" });
				await collapseCard(ctx, card._id);
				await endExperiment(ctx, card, { how: "lapsed" });

				const session = await sessionOfCard(ctx, card);
				if (session?.followUpWorkflowId) {
					await ctx.db.patch("sessions", session._id, {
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

		const { emotionalProfileId } = user;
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
 * Put the caller back at the start of intake. The answers row is left alone.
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
 * Clear the caller's deferred intake answers so each question v2 moved out of
 * the intake is asked again where it lives now. v2 rows only.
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

const MAX_AGE_DECLARATIONS = 100;

/**
 * Delete the caller's age declarations so the date-of-birth gate before a
 * Xolacer chat asks again.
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

const UNLOCK_REPLAY: readonly AchievementId[] = ["joined", "first-session"];

/**
 * Arm the badge unlock moment for the caller with Joined and First session:
 * earns whichever they lack and swaps in a fresh unseen row for the rest.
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

export const seedKindling = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		assertDevToolsEnabled();
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			throw new Error("No such session");
		}
		const { emotionalProfileId } = session;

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
 * Memory items for the What Xolace remembers screen, without a session or a
 * model: one thing they told Xolace and one guess waiting for a check. Nothing
 * is embedded.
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
 * Seed a ready tool check-in: two tools they told, the one it asks about and
 * one more its next step offers when that didn't help. Not embedded.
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
 * Seed the tool check-in above as already answered on Telegram, Not this time.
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

/**
 * Seed what "Make them a kit" waits for (#1238): three tools they told, each
 * credited by a lighter check-in, the newest answered now so today reads
 * lighter, and a need to pick if none is curated. One tool names a person, for
 * the draft to flag. Not embedded.
 */
export const seedHelpingTools = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		if (!(await ctx.db.query("kit_needs").first())) {
			await ctx.db.insert("kit_needs", {
				active: true,
				label: "Exams",
				order: 0,
				slug: "exams",
				updatedAt: now,
				updatedBy: "dev",
			});
		}
		const tools = [
			{
				howToTell: "your head feels clearer",
				name: "your walk round the block",
				steps: ["Put your shoes on", "Walk to the corner and back"],
				whenToUse: "when an exam is close and work piles up",
			},
			{
				howToTell: "you've laughed at least once",
				name: "your call with Kofi",
				steps: ["Ring Kofi"],
				whenToUse: "when you're stuck in your own head",
			},
			{
				howToTell: "your shoulders come down",
				name: "the box breathing",
				steps: ["Breathe in for four", "Hold for four", "Breathe out for four"],
				whenToUse: "when your chest gets tight",
			},
		];
		for (const tool of tools) {
			const itemId = await ctx.db.insert("memory_items", {
				createdAt: now,
				emotionalProfileId: profile._id,
				importance: 0.7,
				lastSeenAt: now,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: tool.name,
				tool,
				type: "tool",
				version: 1,
			});
			const cardId = await ctx.db.insert("follow_up_cards", {
				anchorAnswer: "helped",
				anchorItemId: itemId,
				anchorKind: "tool",
				cardText: "How's it sitting now?",
				createdAt: now,
				emotionalProfileId: profile._id,
				escalationDerived: false,
				resolvedAt: now,
				status: "resolved",
				tier: "standard",
				userResponse: "lighter",
			});
			await ctx.db.insert("memory_outcome_events", {
				answer: "lighter",
				cardId,
				createdAt: now,
				emotionalProfileId: profile._id,
				importance: 0.7,
				itemId,
				weightBefore: 0.6,
			});
		}
		return null;
	},
	returns: v.null(),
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

const OFFER_KIT = "Exam night, sorted";

/** A team kit of plain items on this deployment's shelf, made once. */
async function offerKit(ctx: MutationCtx): Promise<Id<"kits">> {
	for await (const made of ctx.db.query("kit_versions").order("desc")) {
		if (made.name === OFFER_KIT) {
			return made.kitId;
		}
	}
	return await ctx.runMutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dawn",
		forWhen: "The night before an exam",
		items: [
			{
				howToTell: "You can read a line and take it in",
				kind: "plain",
				name: "Ten minutes away from the desk",
				steps: ["Close the book", "Walk to another room", "Come back at ten"],
				whenToUse: "When revision stops going in",
			},
			{
				howToTell: "Your breathing slows",
				kind: "plain",
				name: "Cold water on your wrists",
				steps: ["Run the cold tap", "Hold your wrists under it"],
				whenToUse: "When panic spikes",
			},
			{
				howToTell: "You feel a bit steadier",
				kind: "plain",
				name: "Three slow breaths",
				steps: ["In", "Hold", "Out"],
				whenToUse: "Before you walk in",
			},
		],
		name: OFFER_KIT,
		needs: [{ label: "Exams", slug: "exams" }],
	});
}

/** Adds the kit to theirs, and returns its first item as a tool. */
async function addOfferKit(ctx: MutationCtx): Promise<Id<"memory_items">> {
	const added = await ctx.runMutation(api.kits.install.add, {
		kitId: await offerKit(ctx),
		source: "shelf",
	});
	const install =
		added.ok && (await ctx.db.get("kit_installs", added.installId));
	const toolId = install ? install.items[0]?.toolId : undefined;
	if (!toolId) {
		throw new ConvexError("Couldn't add the kit: is KITS_ENABLED off?");
	}
	return toolId;
}

/**
 * Seed a ready check-in whose not-good answer offers a kit item (#1251): their
 * own copy of a team kit, its first item kept as what fits.
 */
export const seedKitOffer = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const toolId = await addOfferKit(ctx);
		const now = Date.now();
		await ctx.db.insert("follow_up_cards", {
			cardText:
				"A couple of days ago you let something heavy out here. How's it sitting now?",
			createdAt: now,
			emotionalProfileId: profile._id,
			escalationDerived: false,
			fittingTools: [toolId],
			readyAt: now,
			sessionId: await clearForSeedCard(ctx, profile._id),
			status: "ready",
			tier: "standard",
			workflowId: `qa-seed-${now}` as WorkflowId,
		});
		return null;
	},
	returns: v.null(),
});

/** Bring back the check-in after a kit item they were offered, without the wait. */
export const bringBackKitOffer = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const card = await openExperiment(ctx, profile._id);
		if (!card) {
			throw new ConvexError("No kit item has been offered");
		}
		await ctx.db.patch("follow_up_cards", card._id, {
			readyAt: Date.now(),
			status: "ready",
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Seed a `ready` check-in about a told job interview whose day is over, plus
 * two told, named tools for What helped? to offer. The tools are not embedded.
 */
export const seedEventCheckIn = mutation({
	args: {},
	handler: async (ctx) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		const sessionId = await clearForSeedCard(ctx, profile._id);
		const now = Date.now();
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

/**
 * Seed a moment's event check-in as its message goes (#1249): an anticipated
 * moment for this weekday's evening, seen the three weeks before, and the
 * card its check-in opens, with Don't check in about this. No push is sent.
 */
export const seedMomentCheckIn = mutation({
	args: {
		/** Its Nervous answer offers an item from their own copy of a kit (#1252). */
		offersKitItem: v.optional(v.literal(true)),
	},
	handler: async (ctx, { offersKitItem }) => {
		assertDevToolsEnabled();
		const { profile } = await requireAuth(ctx);
		await clearForSeedCard(ctx, profile._id);
		const now = Date.now();
		const today = new Date(now).toISOString().slice(0, 10);
		const weeksAgo = (n: number) =>
			new Date(now - n * 7 * DAY_MS).toISOString().slice(0, 10);
		const itemId = await ctx.db.insert("memory_items", {
			createdAt: now,
			emotionalProfileId: profile._id,
			importance: 0.6,
			lastSeenAt: now,
			latest: true,
			moment: { every: "week", on: new Date(now).getUTCDay(), part: "evening" },
			origin: "inferred",
			quote: "Evenings like this drag",
			seenOn: [weeksAgo(3), weeksAgo(2), weeksAgo(1)],
			sightings: 3,
			source: { kind: "user" },
			status: "suggested",
			text: "This evening of the week tends to be hard for them.",
			type: "anticipated_moment",
			version: 1,
		});
		const outreachId = await ctx.db.insert("outreach", {
			content: { body: "A check-in for tonight." },
			createdAt: now,
			dedupeKey: `qa-seed-moment-${now}`,
			emotionalProfileId: profile._id,
			intent: "event_check_in",
			moment: {
				checkIn: { date: today, kind: "moment" },
				itemId,
				kind: "memory_item",
				until: now + DAY_MS,
			},
			outcome: "queued",
			provenance: { triggerReason: "event_check_in" },
		});
		const outreach = await ctx.db.get("outreach", outreachId);
		const cardId = outreach && (await openEventCheckInCard(ctx, outreach));
		if (!cardId) {
			throw new ConvexError("Memory is off: no moment check-in to seed");
		}
		if (offersKitItem) {
			await ctx.db.patch("follow_up_cards", cardId, {
				fittingTools: [await addOfferKit(ctx)],
			});
		}
		await ctx.db.patch("outreach", outreachId, {
			followUpId: cardId,
			outcome: "suppressed",
			suppressedReason: "no_channel",
		});
		return cardId;
	},
	returns: v.id("follow_up_cards"),
});
