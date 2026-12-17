// @vitest-environment edge-runtime
/**
 * The memory profile built from memory items (#1083), through the memory
 * module: items are kept, a build is queued and claimed off the critical
 * path, a model whose reply each test sets writes the lines, and every reader
 * gets the result through the gate (`openMemory`). The model is the only
 * stand-in; the store, the gate and the ledger are real.
 */
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { adminMemory, memoryAccess, openMemory } from "./gate";

const ITEM_REF = /\b(i\d+)\b/;
const AMA_OR_FAMILY = /Ama|family/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
// Account deletion ends by dropping push tokens: not memory's.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));
const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

/** The forget workflow's start (#1080): its purge runs here by hand. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_forget" as never;
		cancel = async () => undefined;
	}
	return { ...real, WorkflowManager };
});

/**
 * What the model "returns": a reply written from the prompt it was sent, so
 * a test can cite the items it was shown by their text (`cite`).
 */
const model = vi.hoisted(() => ({
	/** The consolidation agent's turns, in order: tool calls, then a stop. */
	agent: [] as { name: string; input: Record<string, unknown> }[][],
	calls: [] as { system: string; user: string }[],
	reply: (_user: string): string | Error | Promise<string> => '{"lines":[]}',
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (args: {
				system: string;
				messages: { content: string }[];
				tools?: unknown[];
			}) => {
				// The consolidation agent: the next scripted turn, else done.
				if (args.tools) {
					const turn = model.agent.shift();
					return {
						content: turn
							? turn.map((t, i) => ({
									id: `tool_${i}`,
									type: "tool_use",
									...t,
								}))
							: [{ text: "Done.", type: "text" }],
						id: "msg_agent",
						stop_reason: turn ? "tool_use" : "end_turn",
						usage: { input_tokens: 900, output_tokens: 200 },
					};
				}
				const user = args.messages[0]?.content ?? "";
				model.calls.push({ system: args.system, user });
				const reply = await model.reply(user);
				if (reply instanceof Error) {
					throw reply;
				}
				return {
					content: [{ text: reply, type: "text" }],
					id: `msg_${model.calls.length}`,
					usage: { input_tokens: 900, output_tokens: 200 },
				};
			},
		},
	}),
}));

/** A line the model writes: its section, its words, the item texts it cites. */
interface Written {
	cites: string[];
	section: string;
	summary?: boolean;
	text: string;
}

/** The ref the prompt gave the item whose sentence is `text`. */
function cite(prompt: string, text: string): string {
	const line = prompt.split("\n").find((l) => l.includes(text));
	const ref = line?.match(ITEM_REF)?.[1];
	// An item the model was not shown: a ref it made up.
	return ref ?? "i999";
}

/** Have the model write these lines, citing items by their sentence. */
const writes = (lines: Written[]) => {
	model.reply = (prompt) =>
		JSON.stringify({
			lines: lines.map((l) => ({
				...l,
				cites: l.cites.map((text) => cite(prompt, text)),
			})),
		});
};

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 9, 2, 12));
	store.clear();
	plus.on = false;
	model.calls = [];
	model.agent = [];
	model.reply = () => '{"lines":[]}';
	user = await asNewUser();
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

/** A kept session of theirs, finished. */
async function session(
	overrides: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		rawInput: "words",
		state: "completed",
		...overrides,
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	return sessionId;
}

/** A memory item, as extraction keeps it: stated, with their words, seen once. */
async function item(
	text: string,
	overrides: Partial<Doc<"memory_items">> = {}
): Promise<Id<"memory_items">> {
	const sessionId = overrides.sessionId ?? (await session());
	const now = Date.now();
	return await user.root.run(async (ctx) => {
		// Extraction marks the session it kept the item from as read.
		const read = await ctx.db
			.query("memory_item_extractions")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
			.first();
		if (!read) {
			await ctx.db.insert("memory_item_extractions", {
				emotionalProfileId: user.profileId,
				extractedAt: now,
				sessionId,
			});
		}
		return await ctx.db.insert("memory_items", {
			createdAt: now,
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: now,
			latest: true,
			origin: "stated",
			quote: text,
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "fact",
			version: 1,
			...overrides,
		});
	});
}

/** Queue a build, as kept items do, and let the queue be claimed and run. */
async function build() {
	await user.root.mutation(internal.memory.profile.queueBuild, {
		profileId: user.profileId,
	});
	await user.root.mutation(internal.memory.profile.claimBuilds, {});
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
}

/** The memory profile a reader carries into a turn. */
const profileFor = async (reader: "mirror" | "talk" = "mirror") =>
	(
		await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, reader, Date.now())
		)
	).profile;

describe("the memory profile", () => {
	it("is built from memory items, and every reader gets it through the gate", async () => {
		await item("Their sister is Ama.", { type: "person" });
		await item("A deadline at work keeps them up.");
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
			{
				cites: ["A deadline at work keeps them up."],
				section: "weighs",
				text: "A work deadline.",
			},
		]);
		await build();

		for (const reader of ["mirror", "talk"] as const) {
			const profile = await profileFor(reader);
			expect(profile).toContain("People:\n- Ama, their sister.");
			expect(profile).toContain("What weighs on them:\n- A work deadline.");
		}
	});
});

/** The lines stored for them, as the purges leave them. */
const storedLines = () =>
	user.root.run(
		async (ctx) =>
			(
				await ctx.db
					.query("memory_profiles")
					.withIndex("by_emotionalProfileId", (q) =>
						q.eq("emotionalProfileId", user.profileId)
					)
					.unique()
			)?.lines.map((l) => l.text) ?? null
	);

const DAY = 24 * 60 * 60 * 1000;

/** They keep six months, and retention runs: older sessions go, with their cascade. */
async function retainSixMonths() {
	await user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				dataRetentionPreference: "6_months",
			});
		}
	});
	await user.root.mutation(internal.jobs.dataRetention.enforce, {
		tier: "6_months",
	});
}

describe("each line traces to its memory items", () => {
	async function twoLines() {
		const sister = await item("Their sister is Ama.", { type: "person" });
		const deadline = await item("A deadline at work keeps them up.");
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
			{
				cites: ["A deadline at work keeps them up."],
				section: "weighs",
				text: "A work deadline.",
			},
		]);
		await build();
		return { deadline, sister };
	}

	it("keeps only lines citing items it was shown", async () => {
		await item("Their sister is Ama.", { type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
			{
				cites: ["Something it never saw."],
				section: "weighs",
				text: "Made up.",
			},
		]);
		await build();

		expect(await storedLines()).toEqual(["Ama, their sister."]);
	});

	it("drops a line at once when an item it cites is declined", async () => {
		const { sister } = await twoLines();
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", sister, { status: "declined" })
		);

		const profile = await profileFor();
		expect(profile).not.toContain("Ama");
		expect(profile).toContain("A work deadline.");
	});

	it("drops a line once the item it cites is replaced by a newer version", async () => {
		const { sister } = await twoLines();
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", sister, { latest: false })
		);

		expect(await profileFor()).not.toContain("Ama");
	});

	it("keeps no line whose evidence data retention purged", async () => {
		const old = await session({ createdAt: Date.now() - 400 * DAY });
		await item("Their sister is Ama.", { sessionId: old, type: "person" });
		await item("A deadline at work keeps them up.");
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
			{
				cites: ["A deadline at work keeps them up.", "Their sister is Ama."],
				section: "weighs",
				summary: true,
				text: "Work, and family.",
			},
			{
				cites: ["A deadline at work keeps them up."],
				section: "weighs",
				text: "A work deadline.",
			},
		]);
		await build();
		await retainSixMonths();

		expect(await storedLines()).toEqual(["A work deadline."]);
		expect(await profileFor()).not.toMatch(AMA_OR_FAMILY);
	});
});

describe("an inference", () => {
	it("reaches the memory profile only after a second sighting, and only as a guess", async () => {
		const guess = await item("Sunday evenings tend to be hard for them.", {
			origin: "inferred",
			quote: undefined,
		});
		writes([
			{
				cites: ["Sunday evenings tend to be hard for them."],
				section: "weighs",
				text: "Sunday evenings.",
			},
		]);
		await build();
		expect(await profileFor()).toBeNull();
		// It was never shown to the model as something a line may rest on.
		expect(model.calls).toHaveLength(0);

		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", guess, { sightings: 2 })
		);
		await build();

		const profile = await profileFor();
		expect(profile).toContain("- [guess] Sunday evenings.");
		expect(profile).toContain("never say them back as something they told you");
	});

	it("speaks as theirs once they confirm it", async () => {
		const guess = await item("Sunday evenings tend to be hard for them.", {
			origin: "inferred",
			quote: undefined,
			sightings: 2,
		});
		writes([
			{
				cites: ["Sunday evenings tend to be hard for them."],
				section: "weighs",
				text: "Sunday evenings.",
			},
		]);
		await build();
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", guess, { status: "confirmed" })
		);

		const profile = await profileFor();
		expect(profile).toContain("- Sunday evenings.");
		expect(profile).not.toContain("[guess]");
	});
});

/** A semantic profile version, as the Reflection Agent writes one. */
const semanticProfile = (sections: {
	calibration?: string;
	emotionalSignatures?: string;
	recurringThemes?: string;
	trajectory?: string;
}) =>
	user.root.mutation(internal.semanticProfiles.createVersion, {
		emotionalProfileId: user.profileId,
		...sections,
		writerVersion: "test",
	});

describe("the cap", () => {
	it("never lets a reader carry more than about 800 tokens, however much is kept", async () => {
		const long = (n: number) =>
			`Item ${n}: ${"a long sentence about their life that goes on and on ".repeat(3)}`;
		const texts = Array.from({ length: 40 }, (_, n) => long(n));
		for (const [n, text] of texts.entries()) {
			await item(text, {
				// Corrected facts ride after the profile too (#1082).
				...(n < 8 ? { status: "confirmed", version: 2 } : {}),
				type: n % 2 ? "person" : "fact",
			});
		}
		await semanticProfile({
			calibration: "Short, warm mirrors land. ".repeat(6),
		});
		const sections = [
			"people",
			"weighs",
			"helps",
			"goals",
			"coming_up",
			"talk",
		];
		writes(
			texts.map((text, n) => ({
				cites: [text],
				section: sections[n % sections.length] ?? "weighs",
				text: text.slice(0, 200),
			}))
		);
		await build();

		for (const reader of ["mirror", "talk"] as const) {
			const profile = (await profileFor(reader)) ?? "";
			// About four characters a token: 800 tokens is 3,200 characters.
			expect(profile.length).toBeLessThanOrEqual(3200);
			expect(profile).toContain("What they have set right since");
			expect(profile).toContain("People:");
		}
		// What is kept is held to each section's size as well.
		expect((await storedLines())?.length).toBeLessThanOrEqual(30);
	});
});

describe("how to talk to them", () => {
	it("carries the tone loop's calibration over from the semantic profile", async () => {
		await semanticProfile({
			calibration: "Short mirrors land; skip questions.",
		});
		await item("They want to be called Ade.", { type: "preference" });
		writes([
			{
				cites: ["They want to be called Ade."],
				section: "talk",
				text: "Call them Ade.",
			},
		]);
		await build();

		expect(await profileFor()).toContain(
			"How to talk to them:\n- Short mirrors land; skip questions.\n- Call them Ade."
		);
	});

	it("still shapes tone as the tone loop rewrites it", async () => {
		await semanticProfile({ calibration: "Short mirrors land." });
		await item("They want to be called Ade.", { type: "preference" });
		writes([
			{
				cites: ["They want to be called Ade."],
				section: "talk",
				text: "Call them Ade.",
			},
		]);
		await build();

		// Loaded late: it reaches the mocked rag module.
		const { writeCalibrationInternal } = await import("../semanticProfiles");
		await user.root.run((ctx) =>
			writeCalibrationInternal(ctx, {
				calibration: "Longer mirrors land now.",
				emotionalProfileId: user.profileId,
				writerVersion: "calibration-test",
			})
		);

		const profile = await profileFor();
		expect(profile).toContain("- Longer mirrors land now.");
		expect(profile).not.toContain("Short mirrors land.");
	});
});

/** Whether the Reflection Agent has stopped writing their semantic profile. */
const retired = () =>
	user.root.query(internal.memory.profile.hasMemoryProfile, {
		profileId: user.profileId,
	});

/** A first memory profile, built from the one session read since memory items. */
async function firstBuild() {
	await item("Their sister is Ama.", { type: "person" });
	writes([
		{
			cites: ["Their sister is Ama."],
			section: "people",
			text: "Ama, their sister.",
		},
	]);
	await build();
}

/** A memory backfill that finished with them. */
const backfilled = (state: "done" | "waiting" = "done") =>
	user.root.run(async (ctx) => {
		const backfillId = await ctx.db.insert("memory_backfills", {
			calls: 1,
			chain: 1,
			createdAt: Date.now(),
			estimate: {
				embeddingTokens: 0,
				inputTokens: 0,
				nanos: 0,
				outputTokens: 0,
			},
			scope: "active",
			sessions: 1,
			sessionsDone: 1,
			since: 0,
			state: "done",
			until: Date.now(),
			users: 1,
			usersDone: 1,
		});
		await ctx.db.insert("memory_backfill_users", {
			backfillId,
			emotionalProfileId: user.profileId,
			sessions: 1,
			sessionsDone: 1,
			state,
		});
	});

describe("while sessions from before memory items wait for a backfill", () => {
	it("readers keep the semantic profile, and the Reflection Agent goes on writing it", async () => {
		// Months of history nothing has read, then one session since.
		await session();
		await semanticProfile({ recurringThemes: "Work pressure." });
		await firstBuild();

		const memory = await user.root.run((ctx) =>
			openMemory(ctx, user.profileId, "mirror", Date.now())
		);
		expect(memory.profile).toContain("Recurring themes: Work pressure.");
		expect(memory.profile).not.toContain("Ama, their sister.");
		expect(memory.profileVersion).toBe(1);
		expect(memory.memoryProfileVersion).toBeUndefined();
		expect(await retired()).toBe(false);
	});

	it("the memory profile takes over once a backfill has finished with them", async () => {
		await session();
		await semanticProfile({ recurringThemes: "Work pressure." });
		await firstBuild();
		await backfilled();

		const profile = await profileFor();
		expect(profile).toContain("Ama, their sister.");
		expect(profile).not.toContain("Recurring themes");
		expect(await retired()).toBe(true);
	});

	it("a session that teaches memory nothing holds nothing back", async () => {
		await session({ safeguardLevel: "crisis" });
		await semanticProfile({ recurringThemes: "Work pressure." });
		await firstBuild();

		expect(await profileFor()).toContain("Ama, their sister.");
	});

	it("sessions memory never reads do not hide the unread ones after them", async () => {
		for (let i = 0; i < 6; i++) {
			await session({ safeguardLevel: "crisis" });
		}
		await session();
		await semanticProfile({ recurringThemes: "Work pressure." });
		await firstBuild();

		expect(await profileFor()).toContain("Recurring themes: Work pressure.");
		expect(await retired()).toBe(false);
	});

	it("a backfill that has not finished with them keeps the semantic profile, whatever it has read", async () => {
		// Their only old session is one memory never reads: nothing looks unread.
		await session({ safeguardLevel: "crisis" });
		await semanticProfile({ recurringThemes: "Work pressure." });
		await firstBuild();
		await backfilled("waiting");

		expect(await profileFor()).toContain("Recurring themes: Work pressure.");
		expect(await retired()).toBe(false);
	});

	it("the semantic profile never comes back once they have forgotten anything", async () => {
		await session();
		await semanticProfile({ recurringThemes: "Their sister Ama." });
		await firstBuild();
		const [sister] = await user.root.run((ctx) =>
			ctx.db.query("memory_items").collect()
		);
		if (!sister) {
			throw new Error("no item");
		}

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: sister._id,
		});
		expect(await profileFor()).toBeNull();

		// Past the undo window, and the do-not-record entry cleared.
		await user.root.mutation(internal.memory.forget.purgeForgotten, {
			forgetId,
		});
		await user.root.run(async (ctx) => {
			for (const entry of await ctx.db
				.query("memory_do_not_record")
				.collect()) {
				await ctx.db.delete("memory_do_not_record", entry._id);
			}
		});
		expect(await profileFor()).toBeNull();
		expect(await retired()).toBe(true);
	});
});

describe("while a user has no memory profile yet (store-gap)", () => {
	it("every reader still gets the semantic profile, held to the cap", async () => {
		await semanticProfile({
			recurringThemes: "Work pressure. ".repeat(400),
			trajectory: "Lighter lately.",
		});

		const profile = (await profileFor()) ?? "";
		expect(profile).toContain("Recurring themes: Work pressure.");
		expect(profile.length).toBeLessThanOrEqual(3200);
	});

	it("shows no emotional signature that cites no session", async () => {
		await semanticProfile({
			emotionalSignatures: "Dread builds before Mondays.",
			recurringThemes: "Work pressure.",
		});

		const profile = await profileFor();
		expect(profile).toContain("Recurring themes: Work pressure.");
		expect(profile).not.toContain("Dread");
	});

	it("never comes back once the memory profile has nothing left in reach", async () => {
		await semanticProfile({ recurringThemes: "Their sister Ama." });
		const sister = await item("Their sister is Ama.", { type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		await build();
		await user.root.run((ctx) =>
			ctx.db.patch("memory_items", sister, { status: "declined" })
		);

		expect(await profileFor()).toBeNull();
	});

	it("is replaced by the memory profile once one is built", async () => {
		await semanticProfile({ recurringThemes: "Work pressure." });
		await item("Their sister is Ama.", { type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		await build();

		const profile = await profileFor();
		expect(profile).toContain("Ama, their sister.");
		expect(profile).not.toContain("Recurring themes");
		expect(await retired()).toBe(true);
	});
});

/** What the memory profile keeps about them, row by table. */
const keptRows = () =>
	user.root.run(async (ctx) => ({
		profiles: (await ctx.db.query("memory_profiles").collect()).length,
		queue: (await ctx.db.query("memory_profile_queue").collect()).length,
		signatures: (await ctx.db.query("signature_insights").collect()).length,
	}));
const NONE = { profiles: 0, queue: 0, signatures: 0 };

describe("nothing is left behind", () => {
	async function keepEverything() {
		const sessionId = await session();
		await item("Their sister is Ama.", { sessionId, type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		await build();
		const other = await session();
		await user.root.run(async (ctx) => {
			await ctx.db.insert("signature_insights", {
				citedSessionIds: [sessionId, other],
				emotionalProfileId: user.profileId,
				runAt: Date.now(),
				text: "Worry tends to lift after they name it.",
				writtenAt: Date.now(),
			});
			await ctx.db.insert("memory_profile_queue", {
				emotionalProfileId: user.profileId,
				queuedAt: Date.now(),
			});
		});
		expect(await keptRows()).toEqual({ profiles: 1, queue: 1, signatures: 1 });
	}

	it("when personal memory is turned off", async () => {
		await keepEverything();
		await user.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await keptRows()).toEqual(NONE);
	});

	it("by the data wipe", async () => {
		await keepEverything();
		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await keptRows()).toEqual(NONE);
	});

	it("by account deletion", async () => {
		await keepEverything();
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);
		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});

		expect(await keptRows()).toEqual(NONE);
	});

	it("and a build read before a wipe keeps nothing", async () => {
		await item("Their sister is Ama.", { type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		model.reply = async (prompt) => {
			// The wipe lands while the model is writing.
			await user.root.mutation(internal.jobs.dataWipe.wipe, {
				emotionalProfileId: user.profileId,
			});
			return JSON.stringify({
				lines: [
					{
						cites: [cite(prompt, "Their sister is Ama.")],
						section: "people",
						text: "Ama.",
					},
				],
			});
		};
		await build();

		expect((await keptRows()).profiles).toBe(0);
	});
});

describe("emotional signatures", () => {
	/** A consolidation pass whose agent writes one signature citing these sessions. */
	async function consolidateWriting(text: string, sessions: Id<"sessions">[]) {
		model.agent = [
			[
				{
					input: { citedSessionIds: sessions, text },
					name: "write_signature",
				},
			],
		];
		return await user.root.action(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: user.profileId }
		);
	}
	const SIGNATURE = "Worry tends to lift once you have said it out loud.";

	it("surface as Plus insights citing their sessions", async () => {
		plus.on = true;
		const a = await session();
		const b = await session();
		await consolidateWriting(SIGNATURE, [a, b]);

		const profile = await profileFor();
		expect(profile).toContain(
			`How their feelings tend to move, across their sessions:\n- ${SIGNATURE}`
		);
		const rows = await user.root.run((ctx) =>
			ctx.db.query("signature_insights").collect()
		);
		expect(rows.map((r) => r.citedSessionIds)).toEqual([[a, b]]);
	});

	it("need sessions of theirs, at least two", async () => {
		plus.on = true;
		const a = await session();
		await consolidateWriting(SIGNATURE, [a]);

		expect(await profileFor()).toBeNull();
	});

	it("are never offered to a free user, nor shown once Plus ends", async () => {
		const a = await session();
		const b = await session();
		await consolidateWriting(SIGNATURE, [a, b]);
		expect(
			await user.root.run((ctx) => ctx.db.query("signature_insights").collect())
		).toEqual([]);

		plus.on = true;
		await consolidateWriting(SIGNATURE, [a, b]);
		plus.on = false;
		expect(await profileFor()).toBeNull();
	});

	it("go when a session they cite is purged, and a newer run replaces an older", async () => {
		plus.on = true;
		const old = await session({ createdAt: Date.now() - 400 * DAY });
		const a = await session();
		const b = await session();
		await consolidateWriting("An older pattern.", [a, b]);
		vi.setSystemTime(Date.now() + 60_000);
		await consolidateWriting(SIGNATURE, [old, a]);
		expect(await profileFor()).not.toContain("An older pattern.");

		await retainSixMonths();

		expect(
			await user.root.run((ctx) => ctx.db.query("signature_insights").collect())
		).toEqual([]);
	});
});

describe("updates are batched off the critical path", () => {
	it("changes close together make one build, recorded in the cost ledger", async () => {
		await item("Their sister is Ama.", { type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		for (let i = 0; i < 3; i++) {
			await user.root.mutation(internal.memory.profile.queueBuild, {
				profileId: user.profileId,
			});
		}
		// Nothing is built until the cron claims the queue.
		expect(await storedLines()).toBeNull();

		await user.root.mutation(internal.memory.profile.claimBuilds, {});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(model.calls).toHaveLength(1);
		expect(await storedLines()).toEqual(["Ama, their sister."]);
		const costs = await user.root.run((ctx) =>
			ctx.db.query("memory_cost_events").collect()
		);
		expect(costs.map((c) => c.feature)).toEqual(["memory_profile_lines"]);
	});

	it("an unreadable reply keeps the profile as it was", async () => {
		await item("Their sister is Ama.", { type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		await build();
		model.reply = () => "Sorry, I can't help with that.";
		await build();

		expect(await storedLines()).toEqual(["Ama, their sister."]);
	});

	it("a memory item kept or seen again queues a build", async () => {
		const sessionId = await session();
		const queued = async () =>
			(
				await user.root.run((ctx) =>
					ctx.db.query("memory_profile_queue").collect()
				)
			).length;
		const save = (text: string) =>
			user.root.mutation(internal.memory.items.saveItems, {
				generation: 0,
				items: [
					{
						item: {
							importance: 0.6,
							origin: "stated",
							quote: text,
							text,
							type: "fact",
						},
						sessionId,
					},
				],
				marks: [],
				profileId: user.profileId,
			});

		await save("A deadline at work keeps them up.");
		expect(await queued()).toBe(1);
		await user.root.mutation(internal.memory.profile.claimBuilds, {});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await queued()).toBe(0);

		await save("A deadline at work keeps them up.");
		expect(await queued()).toBe(1);
	});
});

describe("review fixes (PR #1093)", () => {
	it("the semantic profile stops carrying a claim they forgot before their first build", async () => {
		await semanticProfile({ recurringThemes: "Their sister Ama." });
		const sister = await item("Their sister is Ama.", { type: "person" });

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: sister,
		});
		expect(await profileFor()).toBeNull();

		// Past the undo window: the item, the forget and (if they clear it) the
		// do-not-record entry are gone, and a build has run with nothing left.
		await build();
		await user.root.mutation(internal.memory.forget.purgeForgotten, {
			forgetId,
		});
		await user.root.run(async (ctx) => {
			for (const entry of await ctx.db
				.query("memory_do_not_record")
				.collect()) {
				await ctx.db.delete("memory_do_not_record", entry._id);
			}
		});
		expect(await profileFor()).toBeNull();
	});

	it("a lately line ages out of what readers get, with no build", async () => {
		await item("A hard week at work.");
		writes([
			{
				cites: ["A hard week at work."],
				section: "lately",
				text: "A hard week at work.",
			},
		]);
		await build();
		expect(await profileFor()).toContain("A hard week at work.");

		vi.setSystemTime(Date.now() + 31 * DAY);
		expect(await profileFor()).toBeNull();
	});

	it("a line whose items went unseen for six months ages out, with no build", async () => {
		await item("Their sister is Ama.", { type: "person" });
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		await build();

		vi.setSystemTime(Date.now() + 183 * DAY);
		expect(await profileFor()).toBeNull();
	});

	it("an older build saving last never overwrites a newer one", async () => {
		const sister = await item("Their sister is Ama.", { type: "person" });
		const older = Date.now();
		vi.setSystemTime(older + 60_000);
		writes([
			{
				cites: ["Their sister is Ama."],
				section: "people",
				text: "Ama, their sister.",
			},
		]);
		await build();

		await user.root.mutation(internal.memory.profile.save, {
			generation: 0,
			lines: [
				{
					itemIds: [sister],
					section: "people",
					summary: false,
					text: "Stale line.",
				},
			],
			profileId: user.profileId,
			readAt: older,
		});

		expect(await storedLines()).toEqual(["Ama, their sister."]);
	});
});

describe("an emotional signature about something they forgot", () => {
	it("leaves Plus readers and the admin view, and comes back on undo", async () => {
		plus.on = true;
		const a = await session();
		const b = await session();
		const stress = await item("Exam deadline stress.", { sessionId: a });
		await user.root.run((ctx) =>
			ctx.db.insert("signature_insights", {
				citedSessionIds: [a, b],
				emotionalProfileId: user.profileId,
				runAt: Date.now(),
				text: "Exam deadline stress tends to lift once they name it.",
				writtenAt: Date.now(),
			})
		);
		const shown = async () => ({
			admin: (
				await user.root.run(async (ctx) =>
					adminMemory(ctx, await memoryAccess(ctx, user.profileId, "admin"))
				)
			).signatures.map((s) => s.signature.text),
			reader: (await profileFor()) ?? "",
		});
		expect((await shown()).reader).toContain("Exam deadline stress tends");

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: stress,
		});
		const hidden = await shown();
		expect(hidden.reader).not.toContain("Exam deadline");
		expect(hidden.admin).toEqual([]);

		await user.t.mutation(api.memory.remember.undoForget, { forgetId });
		const back = await shown();
		expect(back.reader).toContain("Exam deadline stress tends");
		expect(back.admin).toEqual([
			"Exam deadline stress tends to lift once they name it.",
		]);
	});
});
