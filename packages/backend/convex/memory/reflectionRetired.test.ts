// @vitest-environment edge-runtime
/**
 * The Reflection Agent's obsolete writes, retired (#1086): once a user has a
 * memory profile (#1083) no reader sees their semantic profile, so the
 * consolidation pass writes no semantic profile version for them and the
 * light pass no trajectory. It still writes calibration and, for Xolace
 * Plus, emotional signatures. A user without a memory profile keeps the old
 * path (store-gap). The model is the only stand-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { openMemory } from "./gate";

const PROFILE_WRITE_PROMPT =
	/profile rules above|profile write|update_profile_section/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

/**
 * The model: the light pass gets a trajectory line; the consolidation agent
 * plays its scripted turns, then stops. Every call and the tools it was
 * offered are kept.
 */
const model = vi.hoisted(() => ({
	agent: [] as { name: string; input: Record<string, unknown> }[][],
	calls: [] as { system: string; tools: string[] }[],
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { system: string; tools?: { name: string }[] }) => {
				model.calls.push({
					system: args.system,
					tools: (args.tools ?? []).map((t) => t.name),
				});
				const turn = args.tools ? model.agent.shift() : undefined;
				return Promise.resolve({
					content: turn
						? turn.map((t, i) => ({ id: `tool_${i}`, type: "tool_use", ...t }))
						: [{ text: "Heading somewhere lighter.", type: "text" }],
					id: `msg_${model.calls.length}`,
					stop_reason: turn ? "tool_use" : "end_turn",
					usage: { input_tokens: 900, output_tokens: 200 },
				});
			},
		},
	}),
}));

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	plus.on = false;
	model.agent = [];
	model.calls = [];
	user = await asNewUser();
});

afterEach(() => {
	vi.useRealTimers();
});

async function session(): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		rawInput: "Work was loud again today.",
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	return sessionId;
}

/** A memory profile row, as a build leaves it. */
const withMemoryProfile = () =>
	user.root.run((ctx) =>
		ctx.db.insert("memory_profiles", {
			emotionalProfileId: user.profileId,
			lines: [],
			updatedAt: Date.now(),
			version: 3,
			writerVersion: "memory-profile-v1-test",
		})
	);

const semanticVersions = () =>
	user.root.run((ctx) =>
		ctx.db
			.query("semantic_profiles")
			.withIndex("by_profile_version", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const lightPass = async () =>
	user.root.action(internal.ai.reflectionAgent.trigger.onSessionComplete, {
		emotionalProfileId: user.profileId,
		sessionId: await session(),
	});

const consolidate = () =>
	user.root.action(internal.ai.reflectionAgent.consolidation.runConsolidation, {
		emotionalProfileId: user.profileId,
	});

const WRITE_PROFILE = {
	input: { recurringThemes: "Work keeps getting loud." },
	name: "update_profile_section",
};

describe("the light pass", () => {
	it("updates no trajectory once they have a memory profile, and calls no model", async () => {
		await withMemoryProfile();

		await lightPass();

		expect(model.calls).toEqual([]);
		expect(await semanticVersions()).toEqual([]);
	});

	it("still updates the trajectory while sessions from before memory items wait for a backfill", async () => {
		await session();
		await user.root.mutation(internal.semanticProfiles.createVersion, {
			emotionalProfileId: user.profileId,
			recurringThemes: "Work keeps getting loud.",
			writerVersion: "test",
		});
		await withMemoryProfile();

		await lightPass();

		expect(model.calls).toHaveLength(1);
		expect((await semanticVersions()).at(-1)?.trajectory).toBe(
			"Heading somewhere lighter."
		);
	});

	it("still updates the trajectory of a user with no memory profile", async () => {
		await lightPass();

		expect((await semanticVersions()).map((p) => p.trajectory)).toEqual([
			"Heading somewhere lighter.",
		]);
	});
});

describe("the consolidation pass", () => {
	it("writes no semantic profile version for a free user with a memory profile, and calls no model", async () => {
		await withMemoryProfile();
		model.agent = [[WRITE_PROFILE]];

		const anchored = await consolidate();

		expect(model.calls).toEqual([]);
		expect(await semanticVersions()).toEqual([]);
		// The anchor still moves, so the pass is not due again every session.
		expect(anchored).toBe(true);
	});

	it("still writes a Plus user's emotional signatures, without offering the profile write", async () => {
		plus.on = true;
		await withMemoryProfile();
		const a = await session();
		const b = await session();
		model.agent = [
			[
				{
					input: {
						citedSessionIds: [a, b],
						text: "Worry tends to lift once it is said out loud.",
					},
					name: "write_signature",
				},
			],
			// Asked for anyway: refused, never written.
			[WRITE_PROFILE],
		];

		const anchored = await consolidate();

		expect(model.calls[0]?.tools).toContain("write_signature");
		expect(model.calls[0]?.tools).not.toContain("update_profile_section");
		expect(model.calls[0]?.system).not.toContain("update_profile_section");
		expect(model.calls[0]?.system).not.toMatch(PROFILE_WRITE_PROMPT);
		expect(await semanticVersions()).toEqual([]);
		expect(anchored).toBe(true);
		const memory = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "mirror", Date.now())
		);
		expect(memory.profile).toContain(
			"Worry tends to lift once it is said out loud."
		);
	});

	it("still writes a semantic profile version for a user with no memory profile", async () => {
		model.agent = [[WRITE_PROFILE]];

		expect(await consolidate()).toBe(true);

		expect((await semanticVersions()).map((p) => p.recurringThemes)).toEqual([
			"Work keeps getting loud.",
		]);
	});

	it("keeps calibration going to their memory profile, and mints no semantic version for it", async () => {
		const profileRow = await withMemoryProfile();
		for (let i = 0; i < 12; i++) {
			const sessionId = await seedSession(user.root, user.profileId, {
				confirmationState: "confirmed",
				mirrorText: "That sounds like a lot to carry.",
				rawInput: "Work was loud again today.",
				state: "completed",
			});
			await seedMetadata(user.root, sessionId, user.profileId);
		}

		await user.root.mutation(
			internal.ai.reflectionAgent.calibration.refreshCalibration,
			{ emotionalProfileId: user.profileId }
		);

		const row = await user.root.run((ctx) =>
			ctx.db.get("memory_profiles", profileRow)
		);
		expect(row?.calibration).toBeTruthy();
		expect(await semanticVersions()).toEqual([]);
	});
});
