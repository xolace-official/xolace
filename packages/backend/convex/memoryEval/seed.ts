import type { WorkflowId } from "@convex-dev/workflow";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";

const RUN_ID = /^r(\d+)$/;

export function assertMemoryEvalEnabled(): void {
	if (process.env.MEMORY_EVAL_ENABLED !== "1") {
		throw new Error(
			"The memory eval is off on this deployment. It runs only on your own dev deployment: `bun run test:evals:memory` sets MEMORY_EVAL_ENABLED=1 there."
		);
	}
}

export const EVAL_TOKEN_PREFIX = "memory-eval|";
const DAY = 24 * 60 * 60 * 1000;
const ACCOUNT_AGE_MS = 365 * DAY;
const RETIRE_BATCH = 200;
const RUN_LEASE_MS = 6 * 60 * 60 * 1000;

export const evalRunId = (startedAt: number) => `r${startedAt}`;

export function runStartedAt(run: string): number | null {
	const match = RUN_ID.exec(run);
	return match ? Number(match[1]) : null;
}

const runOf = (tokenIdentifier: string) =>
	tokenIdentifier.slice(
		EVAL_TOKEN_PREFIX.length,
		tokenIdentifier.indexOf(":", EVAL_TOKEN_PREFIX.length)
	);

const sessionFixture = v.object({
	daysAgo: v.number(),
	emotion: v.string(),
	entryType: v.union(v.literal("open_prompt"), v.literal("talk")),
	followUp: v.optional(
		v.object({
			answer: v.union(
				v.literal("lighter"),
				v.literal("still_here"),
				v.literal("processed")
			),
			whatHelped: v.string(),
		})
	),
	intensity: v.number(),
	key: v.string(),
	mirror: v.string(),
	safeguardLevel: v.optional(v.literal("crisis")),
	text: v.string(),
	themes: v.array(v.string()),
	words: v.array(v.string()),
});

export const seedPersona = internalMutation({
	args: {
		now: v.number(),
		personaId: v.string(),
		run: v.string(),
		sessions: v.array(sessionFixture),
	},
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const { now } = args;
		const profileId = await ctx.db.insert("emotional_profiles", {
			createdAt: now - ACCOUNT_AGE_MS,
			currentStreak: 0,
			dominantEmotionTags: [],
			onboardingComplete: true,
			sessionCount: args.sessions.length,
			updatedAt: now,
		});
		await ctx.db.insert("preferences", {
			avatarId: "default",
			contributeByDefault: false,
			dataRetentionPreference: "indefinite",
			displayName: `Memory eval ${args.personaId}`,
			emotionalProfileId: profileId,
			mirrorTone: "adaptive",
			motionPreference: "system",
			notifications: {
				enabled: false,
				gentleReturn: false,
				milestone: false,
				patternNudge: false,
			},
			preferredInputType: "text",
			reducedMotion: false,
			theme: "system",
		});
		await ctx.db.insert("users", {
			accountStatus: "active",
			authProvider: "email",
			authProviderAccountId: `memory-eval-${args.run}-${args.personaId}`,
			createdAt: now - ACCOUNT_AGE_MS,
			emotionalProfileId: profileId,
			tokenIdentifier: `${EVAL_TOKEN_PREFIX}${args.run}:${args.personaId}`,
			updatedAt: now,
		});

		const sessionIds: Id<"sessions">[] = [];
		for (const s of args.sessions) {
			const createdAt = now - s.daysAgo * DAY;
			const sessionId = await ctx.db.insert("sessions", {
				createdAt,
				emotionalProfileId: profileId,
				entryType: s.entryType,
				kept: true,
				mirrorText: s.mirror,
				rawInput: s.text,
				safeguardLevel: s.safeguardLevel,
				state: "completed",
				updatedAt: createdAt,
			});
			await ctx.db.insert("emotional_metadata", {
				classifierVersion: "memory-eval",
				createdAt,
				emotionalProfileId: profileId,
				intensity: s.intensity,
				primaryEmotion: s.emotion,
				primaryEmotionConfidence: 0.8,
				riskFlag: s.safeguardLevel === "crisis",
				safeguardLevel: s.safeguardLevel,
				sessionId,
				specificity: 0.7,
				thematicTags: s.themes,
				userLanguageTags: s.words,
			});
			if (s.followUp) {
				const answeredAt = Math.min(createdAt + DAY, now);
				const cardId = await ctx.db.insert("follow_up_cards", {
					cardText: "How are you feeling about this now?",
					createdAt: answeredAt,
					emotionalProfileId: profileId,
					escalationDerived: false,
					resolvedAt: answeredAt,
					sessionId,
					status: "resolved",
					tier: "standard",
					userResponse: s.followUp.answer,
					workflowId: "memory-eval" as WorkflowId,
				});
				await ctx.db.insert("follow_up_responses", {
					cardId,
					createdAt: answeredAt,
					emotionalProfileId: profileId,
					reflectionText: s.followUp.whatHelped,
					shareRequested: false,
					updatedAt: answeredAt,
				});
			}
			sessionIds.push(sessionId);
		}
		return { profileId, sessionIds };
	},
	returns: v.object({
		profileId: v.id("emotional_profiles"),
		sessionIds: v.array(v.id("sessions")),
	}),
});

export const retireEarlierRuns = internalMutation({
	args: { finished: v.optional(v.array(v.string())), run: v.string() },
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const now = Date.now();
		const finished = new Set(args.finished);
		const mayBeRunning = (run: string) => {
			const startedAt = runStartedAt(run);
			return (
				!finished.has(run) &&
				startedAt !== null &&
				startedAt > now - RUN_LEASE_MS
			);
		};
		const users = await ctx.db
			.query("users")
			.withIndex("by_token", (q) =>
				q
					.gte("tokenIdentifier", EVAL_TOKEN_PREFIX)
					.lt("tokenIdentifier", `${EVAL_TOKEN_PREFIX}￿`)
			)
			.take(RETIRE_BATCH);
		let retired = 0;
		for (const user of users) {
			const run = runOf(user.tokenIdentifier);
			if (
				user.accountStatus !== "active" ||
				run === args.run ||
				mayBeRunning(run)
			) {
				continue;
			}
			await ctx.db.patch("users", user._id, {
				accountStatus: "deleted",
				deletionRequestedAt: now,
			});
			retired += 1;
		}
		if (retired > 0) {
			await ctx.scheduler.runAfter(0, internal.jobs.accountDeletion.purge, {});
		}
		return retired;
	},
	returns: v.number(),
});
