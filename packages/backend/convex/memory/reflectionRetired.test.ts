// @vitest-environment edge-runtime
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
	it("still updates the trajectory of a user with no memory profile", async () => {
		await lightPass();

		expect((await semanticVersions()).map((p) => p.trajectory)).toEqual([
			"Heading somewhere lighter.",
		]);
	});
});

describe("the consolidation pass", () => {
	it("still writes a semantic profile version for a user with no memory profile", async () => {
		model.agent = [[WRITE_PROFILE]];

		expect(await consolidate()).toBe(true);

		expect((await semanticVersions()).map((p) => p.recurringThemes)).toEqual([
			"Work keeps getting loud.",
		]);
	});
});
