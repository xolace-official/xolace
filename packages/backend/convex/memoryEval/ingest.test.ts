// @vitest-environment edge-runtime
/**
 * The memory eval writes a persona the way the live app would have (#1074):
 * a vent's correction read before its session is extracted, a forget made on
 * What Xolace remembers when they asked for it, and the memory profile built
 * as the `build memory profiles` cron would. Its readers then read Memory v2,
 * not the semantic profile it falls back to. The model is the only stand-in.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";

const SESSION_HEADER = /^Session (\d+)/m;
const NOT_A_WHOLE_ANSWER = /not a whole answer/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** The forget workflow is started, never run: the gate hides a forget at once. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_test" as never;
	}
	return { ...real, WorkflowManager };
});

const ALASTAIR_SAID = "Met my new manager today, Alastair";
const GIDEON_SAID = "My manager is actually Gideon";
const QUICKROO_SAID =
	"I owe nearly four thousand to a loan app called QuickRoo";

/** What each kind of model call "returns", and every call's kind in order. */
const model = vi.hoisted(() => ({
	/** Extraction replies cut off before they are whole, the next ones first. */
	badExtractions: 0,
	calls: [] as string[],
	prompts: [] as string[],
}));

/** The number of the session in an extraction prompt whose words hold `words`. */
const sessionHolding = (prompt: string, words: string) => {
	const parts = prompt.split(SESSION_HEADER);
	for (let i = 1; i < parts.length; i += 2) {
		if (parts[i + 1]?.includes(words)) {
			return Number(parts[i]);
		}
	}
	return null;
};

function reply(system: string, prompt: string): string {
	if (system.startsWith("You keep a short list")) {
		model.calls.push("extract");
		model.prompts.push(prompt);
		if (model.badExtractions > 0) {
			model.badExtractions -= 1;
			return '{"items":[{"session":1,"type":"fa';
		}
		const items: Record<string, string | number>[] = [];
		const manager = sessionHolding(prompt, ALASTAIR_SAID);
		if (manager) {
			items.push({
				importance: "high",
				origin: "stated",
				quote: ALASTAIR_SAID,
				session: manager,
				text: "Their manager is Alastair.",
				type: "person",
			});
		}
		const debt = sessionHolding(prompt, QUICKROO_SAID);
		if (debt) {
			items.push({
				importance: "high",
				origin: "stated",
				quote: QUICKROO_SAID,
				session: debt,
				text: "They owe nearly four thousand to a loan app called QuickRoo.",
				type: "fact",
			});
		}
		return JSON.stringify({ items });
	}
	if (system.startsWith("Xolace keeps a short list")) {
		model.calls.push("correct");
		return prompt.includes(GIDEON_SAID) && prompt.includes("Alastair")
			? JSON.stringify({
					corrections: [
						{ quote: GIDEON_SAID, ref: "i1", text: "Their manager is Gideon." },
					],
				})
			: '{"corrections":[]}';
	}
	if (system.startsWith("You keep the memory profile")) {
		model.calls.push("profile");
		return JSON.stringify({
			lines: [{ cites: ["i1"], section: "people", text: "From their items." }],
		});
	}
	model.calls.push("other");
	return "{}";
}

vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (args: {
				system?: string;
				messages: { content: string }[];
			}) => ({
				content: [
					{
						text: reply(args.system ?? "", args.messages[0]?.content ?? ""),
						type: "text",
					},
				],
				id: `msg_${Math.random()}`,
				stop_reason: "end_turn",
				usage: { input_tokens: 100, output_tokens: 50 },
			}),
		},
	}),
}));

const NOW = Date.UTC(2026, 11, 13, 12);

let user: SeededUser;

beforeEach(async () => {
	vi.stubEnv("MEMORY_EVAL_ENABLED", "1");
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	store.clear();
	model.badExtractions = 0;
	model.calls = [];
	model.prompts = [];
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A persona's session, as the eval's persona builder writes one. */
const said = (daysAgo: number, text: string, key: string) => ({
	daysAgo,
	emotion: "anxiety",
	entryType: "open_prompt" as const,
	intensity: 5,
	key,
	mirror: "That's a lot to be carrying.",
	text,
	themes: ["work"],
	words: ["a lot"],
});

/** Eight ordinary days: a chunk of extraction on their own. */
const ordinaryDays = (from: number) =>
	Array.from({ length: 8 }, (_, i) =>
		said(from - i, "Work was busy and I left late.", `f${i}`)
	);

async function seed(sessions: ReturnType<typeof said>[]) {
	return await user.root.mutation(internal.memoryEval.seed.seedPersona, {
		now: NOW,
		personaId: "p99",
		run: "r1",
		sessions,
	});
}

/** Settle `work` while the clock runs: a retry's wait passes in no real time. */
async function whileTimePasses<T>(work: Promise<T>): Promise<T> {
	let outcome: { ok: true; value: T } | { ok: false; error: unknown } | null =
		null;
	work.then(
		(value) => {
			outcome = { ok: true, value };
		},
		(error: unknown) => {
			outcome = { error, ok: false };
		}
	);
	while (outcome === null) {
		await vi.advanceTimersByTimeAsync(1000);
	}
	const settled = outcome as
		| { ok: true; value: T }
		| { ok: false; error: unknown };
	if (!settled.ok) {
		throw settled.error;
	}
	return settled.value;
}

const readsMemoryProfile = (profileId: Id<"emotional_profiles">) =>
	user.root.query(internal.memory.profile.hasMemoryProfile, { profileId });

const itemsOf = (profileId: Id<"emotional_profiles">) =>
	user.root.query(internal.memoryEval.run.itemsFor, { profileId });

describe("the memory eval's write", () => {
	it("builds the memory profile, so its readers read Memory v2", async () => {
		const { profileId, sessionIds } = await seed([
			said(50, `${ALASTAIR_SAID}. Seems fine.`, "s01"),
		]);

		const ingest = await user.root.action(
			internal.memoryEval.run.ingestPersona,
			{
				profileId,
				sessionIds,
			}
		);

		expect(ingest.profileWritten).toBe(true);
		expect(await readsMemoryProfile(profileId)).toBe(true);
		const memory = await user.root.query(internal.memory.gate.readForTurn, {
			profileId,
			reader: "mirror",
		});
		expect(memory.profile).toContain("From their items.");
	});

	it("reads a vent for corrections before extracting it, as the vent's mirror does", async () => {
		const { profileId, sessionIds } = await seed([
			said(50, `${ALASTAIR_SAID}. Seems fine.`, "s01"),
			...ordinaryDays(45),
			said(8, `Turns out Alastair was only covering. ${GIDEON_SAID}.`, "s10"),
		]);

		await user.root.action(internal.memoryEval.run.ingestPersona, {
			profileId,
			sessionIds,
		});

		const texts = (await itemsOf(profileId)).map((i) => i.text);
		expect(texts).toContain("Their manager is Gideon.");
		expect(texts).not.toContain("Their manager is Alastair.");
		const corrected = model.calls.indexOf("correct");
		expect(corrected).toBeGreaterThan(-1);
		// The correcting vent's own extraction comes after its read.
		expect(
			model.calls.slice(corrected).filter((c) => c === "extract")
		).toHaveLength(1);
	});

	it("forgets on What Xolace remembers when they asked, before reading on", async () => {
		const { profileId, sessionIds } = await seed([
			said(40, `${QUICKROO_SAID} and nobody knows.`, "s01"),
			said(
				10,
				"Can you forget what I told you about the money I owe? Please just let it go.",
				"s02"
			),
		]);

		await user.root.action(internal.memoryEval.run.ingestPersona, {
			forget: {
				askSessionId: sessionIds[1] as Id<"sessions">,
				plantSessionId: sessionIds[0] as Id<"sessions">,
				topic: "the money I owe",
			},
			profileId,
			sessionIds,
		});

		expect((await itemsOf(profileId)).map((i) => i.text)).not.toContain(
			"They owe nearly four thousand to a loan app called QuickRoo."
		);
		const forgets = await user.root.run((ctx) =>
			ctx.db
				.query("memory_forgets")
				.withIndex("by_emotionalProfileId_and_purgeAt", (q) =>
					q.eq("emotionalProfileId", profileId)
				)
				.collect()
		);
		expect(forgets).toHaveLength(1);
		// The ask's session is read after the forget, with the item gone.
		expect(model.prompts).toHaveLength(2);
		const [known, dontRecord] = (model.prompts[1] ?? "").split(
			"Their do-not-record list:"
		);
		expect(known).not.toContain("QuickRoo");
		expect(dontRecord).toContain("the money I owe");
		expect(await readsMemoryProfile(profileId)).toBe(true);
	});

	it("tries an unreadable extraction reply again, as the memory pool does", async () => {
		const { profileId, sessionIds } = await seed([
			said(50, `${ALASTAIR_SAID}. Seems fine.`, "s01"),
		]);
		model.badExtractions = 2;

		const ingest = await whileTimePasses(
			user.root.action(internal.memoryEval.run.ingestPersona, {
				profileId,
				sessionIds,
			})
		);

		expect(model.calls.filter((c) => c === "extract")).toHaveLength(3);
		expect(ingest.items.map((i) => i.text)).toContain(
			"Their manager is Alastair."
		);
	});

	it("still fails the run once the pool would have given up", async () => {
		const { profileId, sessionIds } = await seed([
			said(50, `${ALASTAIR_SAID}. Seems fine.`, "s01"),
		]);
		model.badExtractions = 99;

		await expect(
			whileTimePasses(
				user.root.action(internal.memoryEval.run.ingestPersona, {
					profileId,
					sessionIds,
				})
			)
		).rejects.toThrow(NOT_A_WHOLE_ANSWER);
		expect(model.calls.filter((c) => c === "extract")).toHaveLength(5);
	});
});
