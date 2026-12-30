import type { WithoutSystemFields } from "convex/server";
import type { TestConvex } from "convex-test";
import { expect } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import type { ClassificationResult } from "../ai/providers/anthropic";
import {
	EMPTY_CATEGORIES,
	type ModerationResult,
} from "../ai/providers/moderation";
import type schema from "../schema";
import { asNewUser, asUnauthed, type SeededUser } from "./harness.helpers";

type Root = TestConvex<typeof schema>;

type StoredMetadata = Omit<
	Doc<"emotional_metadata">,
	"_id" | "_creationTime" | "createdAt"
>;

export async function expectCode(run: () => Promise<unknown>, code: string) {
	await expect(run()).rejects.toMatchObject({ data: { code } });
}

/** Makes them a Xolacer with a finished profile: what vouching for a kit asks (#1246). */
export const becomeXolacer = (u: SeededUser) =>
	u.root.run(async (ctx) => {
		await ctx.db.patch("users", u.userId, { isXolacer: true });
		await ctx.db.insert("xolacer_profiles", {
			active: true,
			complete: true,
			createdAt: 0,
			displayName: "River",
			emotionalProfileId: u.profileId,
			updatedAt: 0,
		});
	});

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

/** A seeker's request waiting for a Xolacer, who knows them as "Camper AB12". */
async function seedRequest(seeker: SeededUser, xolacer: SeededUser) {
	return await seeker.root.run((ctx) =>
		ctx.db.insert("xolacer_conversations", {
			camperTag: "AB12",
			requestedAt: Date.now(),
			status: "requested",
			userProfileId: seeker.profileId,
			xolacerProfileId: xolacer.profileId,
		})
	);
}

async function newPair(root?: Root) {
	const seeker = await asNewUser(1, root);
	const xolacer = await asNewUser(2, seeker.root);
	await becomeXolacer(xolacer);
	return { seeker, xolacer };
}

/** A seeker, the Xolacer "River", and the request waiting between them. */
export async function requestedPair() {
	const { seeker, xolacer } = await newPair();
	const requestId = await seedRequest(seeker, xolacer);
	return { requestId, root: seeker.root, seeker, xolacer };
}

/** More reads than what a chat does needs, and fewer than `manyOf` leaves to read. */
export const READS = { documentsRead: 250 };

/** A new pair, where a function that reads more than `READS` fails. */
export const pairWithLimits = (limits: Partial<typeof READS> = READS) =>
	newPair(asUnauthed(limits));

/** Rows enough that a function which reads them all fails under `READS`. */
export async function manyOf<Table extends TableNames>(
	root: Root,
	table: Table,
	row: (n: number) => WithoutSystemFields<Doc<Table>>
) {
	for (let n = 0; n <= READS.documentsRead; n += 1) {
		await root.run((ctx) => ctx.db.insert(table, row(n)));
	}
}

/** An accepted Xolacer chat, between a new pair unless given one. Needs `CHAT_V1_LIVE` on. */
export async function openChat(pair?: {
	seeker: SeededUser;
	xolacer: SeededUser;
}) {
	const { requestId, seeker, xolacer } = pair
		? { ...pair, requestId: await seedRequest(pair.seeker, pair.xolacer) }
		: await requestedPair();
	const conversationId = await xolacer.t.mutation(
		api.xolacers.requests.accept,
		{ requestId }
	);
	return { conversationId, requestId, root: seeker.root, seeker, xolacer };
}

/**
 * Their chat the other way round, blocked on Stream: it closed that row alone, and nobody recorded
 * who made it.
 */
export const blockOnStream = ({
	root,
	seeker,
	xolacer,
}: Pick<Awaited<ReturnType<typeof openChat>>, "root" | "seeker" | "xolacer">) =>
	root.run((ctx) =>
		ctx.db.insert("xolacer_conversations", {
			closedReason: "blocked",
			requestedAt: 0,
			status: "closed",
			streamChannelId: "xolacer_back",
			userProfileId: xolacer.profileId,
			xolacerProfileId: seeker.profileId,
		})
	);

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

/**
 * `count` kit tools (#1189), newer than anything seeded before them, as one
 * kit's install would add them. Enough of them overflow a reader's limit.
 */
export async function seedKitTools(
	root: Root,
	profileId: Id<"emotional_profiles">,
	count: number,
	tool: { text: string; whenToUse: string } = {
		text: "A kit's tool",
		whenToUse: "When it all gets loud",
	}
): Promise<Id<"memory_items">[]> {
	const now = Date.now();
	return await root.run(async (ctx) => {
		const ids: Id<"memory_items">[] = [];
		for (let i = 0; i < count; i++) {
			ids.push(
				await ctx.db.insert("memory_items", {
					createdAt: now,
					emotionalProfileId: profileId,
					fromKit: true,
					importance: 0.6,
					lastSeenAt: now,
					latest: true,
					origin: "stated",
					sightings: 1,
					source: {
						installId: "install1",
						itemKey: `item${i}`,
						kind: "kit",
						kitId: "exam-night",
						version: 1,
					},
					status: "confirmed",
					text: tool.text,
					tool: { name: tool.text, steps: [], whenToUse: tool.whenToUse },
					type: "tool",
					version: 1,
				})
			);
		}
		return ids;
	});
}
