import type { TestConvex } from "convex-test";
import { expect } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { ClassificationResult } from "../ai/providers/anthropic";
import {
	EMPTY_CATEGORIES,
	type ModerationResult,
} from "../ai/providers/moderation";
import type schema from "../schema";

type Root = TestConvex<typeof schema>;

type StoredMetadata = Omit<
	Doc<"emotional_metadata">,
	"_id" | "_creationTime" | "createdAt"
>;

export async function expectCode(run: () => Promise<unknown>, code: string) {
	await expect(run()).rejects.toMatchObject({ data: { code } });
}

export async function scheduledCalls(
	root: Root
): Promise<{ name: string; args: Record<string, unknown> }[]> {
	return (await allScheduledCalls(root)).filter(
		(j) =>
			!(
				j.name.endsWith("streamSetup:addToXolaceChannel") ||
				j.name.endsWith(WELCOME_JOB) ||
				j.name.endsWith("achievements/push:sendMissedPush") ||
				j.name.endsWith("achievements/unlock:foldUnseen")
			)
	);
}

const WELCOME_JOB = "outreach/welcome:sendWelcome";

/**
 * convex-test reports "ai/tts:generateMirrorAudio"; a real deployment reports
 * "ai/tts.js:generateMirrorAudio". Normalise so an assertion reads the same
 * either way.
 */
const jobName = (name: string) => name.replace(".js:", ":");

export async function allScheduledCalls(
	root: Root
): Promise<{ name: string; args: Record<string, unknown> }[]> {
	const jobs = await root.run((ctx) =>
		ctx.db.system.query("_scheduled_functions").collect()
	);
	return jobs.map((j) => ({
		args: (j.args[0] ?? {}) as Record<string, unknown>,
		name: jobName(j.name),
	}));
}

export async function cancelWelcome(root: Root): Promise<void> {
	await root.run(async (ctx) => {
		const jobs = await ctx.db.system.query("_scheduled_functions").collect();
		for (const job of jobs) {
			if (
				job.state.kind === "pending" &&
				jobName(job.name).endsWith(WELCOME_JOB)
			) {
				await ctx.scheduler.cancel(job._id);
			}
		}
	});
}

export async function runEvaluations(root: Root): Promise<void> {
	const pending = await root.run(async (ctx) => {
		const jobs = (
			await ctx.db.system.query("_scheduled_functions").collect()
		).filter(
			(j) =>
				j.state.kind === "pending" &&
				j.name.replace(".js:", ":").endsWith("compounding/stretches:evaluate")
		);
		for (const j of jobs) {
			await ctx.scheduler.cancel(j._id);
		}
		return jobs;
	});
	for (const j of pending) {
		await root.mutation(
			internal.compounding.stretches.evaluate,
			j.args[0] as never
		);
	}
}

export const scheduled = (
	calls: { name: string; args: Record<string, unknown> }[],
	suffix: string
) => calls.find((c) => c.name.endsWith(suffix));

export function classificationResult(
	overrides: Partial<ClassificationResult> = {}
): ClassificationResult {
	return {
		intensity: 5,
		primaryEmotion: "anxiety",
		primaryEmotionConfidence: 0.8,
		requiresFollowUp: false,
		specificity: 7,
		supportNeed: "none",
		thematicTags: ["work"],
		userLanguageTags: ["stretched thin"],
		...overrides,
	};
}

export function moderationResult(
	overrides: {
		flagged?: boolean;
		categories?: Partial<ModerationResult["categories"]>;
		categoryScores?: Record<string, number>;
	} = {}
): ModerationResult {
	return {
		categories: { ...EMPTY_CATEGORIES, ...overrides.categories },
		categoryScores: overrides.categoryScores ?? {},
		flagged: overrides.flagged ?? false,
	};
}

export async function seedSession(
	root: Root,
	profileId: Id<"emotional_profiles">,
	overrides: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const now = Date.now();
	return await root.run((ctx) =>
		ctx.db.insert("sessions", {
			createdAt: now,
			emotionalProfileId: profileId,
			entryType: "open_prompt",
			kept: true,
			state: "processing",
			updatedAt: now,
			...overrides,
		})
	);
}

export async function seedMetadata(
	root: Root,
	sessionId: Id<"sessions">,
	profileId: Id<"emotional_profiles">,
	overrides: Partial<Doc<"emotional_metadata">> = {}
): Promise<Id<"emotional_metadata">> {
	return await root.run((ctx) =>
		ctx.db.insert("emotional_metadata", {
			...classificationArgs({ emotionalProfileId: profileId, sessionId }),
			createdAt: Date.now(),
			...overrides,
		})
	);
}

export async function seedConversation(
	root: Root,
	profileId: Id<"emotional_profiles">,
	status: Doc<"xolacer_conversations">["status"] = "open"
): Promise<Id<"xolacer_conversations">> {
	return await root.run((ctx) =>
		ctx.db.insert("xolacer_conversations", {
			requestedAt: Date.now(),
			status,
			userProfileId: profileId,
			xolacerProfileId: profileId,
		})
	);
}

export function classificationArgs(
	args: Partial<StoredMetadata> & {
		sessionId: Id<"sessions">;
		emotionalProfileId: Id<"emotional_profiles">;
	}
): StoredMetadata {
	return {
		classifierVersion: "test-v1",
		intensity: 8,
		primaryEmotion: "anxiety",
		primaryEmotionConfidence: 0.8,
		riskFlag: false,
		specificity: 0.7,
		thematicTags: ["work"],
		userLanguageTags: ["overwhelmed"],
		...args,
	};
}
