// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedKitTools, seedSession } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";

const FORBIDDEN = /forbidden|Admin role required/;
const HIDDEN_PET_NAMES = /Rex|Max/;
const PRIVATE_DETAILS = /Ama|canal|Kilnhouse|12-17/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_test" as never;
		cancel = async () => undefined;
	}
	return { ...real, WorkflowManager };
});

const ADMIN = 9;
const clerkIdOf = (n: number) => makeIdentity(n).subject;

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 11, 12, 12));
	store.clear();
	plus.on = false;
	user = await asNewUser();
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const view = (clerkUserId = clerkIdOf(1)) =>
	asAdmin(ADMIN, user.root).mutation(api.admin.memoryView.viewUserMemory, {
		clerkUserId,
	});

const session = (overrides: Partial<Doc<"sessions">> = {}) =>
	seedSession(user.root, user.profileId, { state: "completed", ...overrides });

async function item(
	text: string,
	overrides: Partial<Doc<"memory_items">> = {}
): Promise<Id<"memory_items">> {
	const sessionId =
		overrides.source && overrides.source.kind !== "session"
			? undefined
			: (overrides.sessionId ?? (await session()));
	const now = Date.now();
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: now,
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: now,
			latest: true,
			origin: "stated",
			quote: text,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "fact",
			version: 1,
			...overrides,
			...(sessionId ? { sessionId } : {}),
		})
	);
}

const profileWith = (lines: Doc<"memory_profiles">["lines"]) =>
	user.root.run((ctx) =>
		ctx.db.insert("memory_profiles", {
			calibration: "Short replies land best.",
			emotionalProfileId: user.profileId,
			lines,
			updatedAt: Date.now(),
			version: 3,
			writerVersion: "profile-v1-test",
		})
	);

const line = (text: string, itemIds: Id<"memory_items">[]) => ({
	at: Date.now(),
	itemIds,
	section: "people" as const,
	text,
});

async function followUp(
	overrides: Partial<Doc<"follow_up_cards">> = {}
): Promise<Id<"follow_up_cards">> {
	const sessionId = overrides.sessionId ?? (await session());
	return await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How is the week sitting with you now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			resolvedAt: Date.now(),
			status: "resolved",
			tier: "standard",
			userResponse: "lighter",
			workflowId: "wf_test" as WorkflowId,
			...overrides,
			sessionId,
		})
	);
}

const outcome = (
	cardId: Id<"follow_up_cards">,
	itemId: Id<"memory_items">,
	overrides: Partial<Doc<"memory_outcome_events">> = {}
) =>
	user.root.run(async (ctx) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (!card?.sessionId) {
			throw new Error("no such follow-up");
		}
		return await ctx.db.insert("memory_outcome_events", {
			answer: "lighter",
			cardId,
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.7,
			itemId,
			sessionId: card.sessionId,
			weightBefore: 0.6,
			...overrides,
		});
	});

const shownIds = (result: Awaited<ReturnType<typeof view>>) =>
	result?.chains.flatMap((c) => c.versions.map((v) => v.id)) ?? [];

const setMemory = (enabled: boolean) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				personalMemoryEnabled: enabled,
			});
		}
	});

describe("viewUserMemory: who may look", () => {
	it("rejects anyone without the admin role, and writes nothing", async () => {
		await expect(
			asUser(2, user.root).mutation(api.admin.memoryView.viewUserMemory, {
				clerkUserId: clerkIdOf(1),
			})
		).rejects.toThrow(FORBIDDEN);
		await expect(
			user.t.mutation(api.admin.memoryView.viewUserMemory, {
				clerkUserId: clerkIdOf(1),
			})
		).rejects.toThrow(FORBIDDEN);

		const rows = await user.root.run((ctx) =>
			ctx.db.query("admin_audit_log").take(5)
		);
		expect(rows).toEqual([]);
	});

	it("writes one audit row per look, a user who doesn't exist included", async () => {
		await view();
		expect(await view(clerkIdOf(5))).toBeNull();

		const rows = await user.root.run((ctx) =>
			ctx.db.query("admin_audit_log").take(5)
		);
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({
			action: "memory_viewed",
			adminClerkUserId: clerkIdOf(ADMIN),
			at: Date.now(),
			targetClerkUserId: clerkIdOf(1),
		});
		expect(rows[1]).toMatchObject({ targetClerkUserId: clerkIdOf(5) });
	});

	it("is read-only: the audit row is the only write", async () => {
		const sister = await item("Their sister is Ama.", { type: "person" });
		await profileWith([line("Ama, their sister.", [sister])]);
		const cardId = await followUp({
			anchorItemId: sister,
			anchorKind: "told_item",
			anchorQuestion: "How are things with Ama since?",
		});
		await outcome(cardId, sister);
		const memoryTables = () =>
			user.root.run(async (ctx) => ({
				cards: await ctx.db.query("follow_up_cards").take(5),
				items: await ctx.db.query("memory_items").take(50),
				outcomes: await ctx.db.query("memory_outcome_events").take(5),
				profiles: await ctx.db.query("memory_profiles").take(5),
				queue: await ctx.db.query("memory_profile_queue").take(5),
			}));
		const before = await memoryTables();

		await view();

		expect(await memoryTables()).toEqual(before);
	});
});

describe("viewUserMemory: what it shows", () => {
	it("shows each item's type, source, stated or guessed, status and version, with its version chain", async () => {
		const sessionId = await session();
		const first = await item("Their brother is Kofi.", {
			latest: false,
			sessionId,
			type: "person",
		});
		const second = await item("Their brother is Kwame.", {
			chainId: first,
			sessionId,
			type: "person",
			version: 2,
		});
		const guess = await item("Mornings are hard.", {
			origin: "inferred",
			quote: undefined,
			status: "declined",
		});
		const theirs = await item("They like short replies.", {
			source: { kind: "user" },
			status: "confirmed",
			type: "preference",
		});
		const someoneElse = await asNewUser(2, user.root);
		await someoneElse.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: someoneElse.profileId,
				importance: 0.5,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "suggested",
				text: "Not theirs.",
				type: "fact",
				version: 1,
			})
		);

		const result = await view();

		expect(result?.personalMemory).toBe(true);
		const chain = result?.chains.find((c) =>
			c.versions.some((v) => v.id === second)
		);
		expect(chain?.versions.map((v) => [v.id, v.version, v.latest])).toEqual([
			[second, 2, true],
			[first, 1, false],
		]);
		expect(chain?.versions[0]).toMatchObject({
			inReach: true,
			origin: "stated",
			sessionId,
			source: { kind: "session" },
			status: "suggested",
			text: "Their brother is Kwame.",
			type: "person",
		});
		expect(chain?.versions[1]?.inReach).toBe(false);
		const declined = result?.chains
			.flatMap((c) => c.versions)
			.find((v) => v.id === guess);
		expect(declined).toMatchObject({
			inReach: false,
			origin: "inferred",
			status: "declined",
		});
		const told = result?.chains
			.flatMap((c) => c.versions)
			.find((v) => v.id === theirs);
		expect(told).toMatchObject({
			source: { kind: "user" },
			status: "confirmed",
			type: "preference",
		});
		expect(told?.sessionId).toBeUndefined();
		expect(shownIds(result)).toHaveLength(4);
		expect(result?.sessions).toContainEqual({
			createdAt: Date.now(),
			entryType: "open_prompt",
			id: sessionId,
		});
		expect(JSON.stringify(result?.sessions)).not.toContain("rawInput");
	});

	it("shows the memory profile with each line's evidence, and whether readers see it", async () => {
		const sister = await item("Their sister is Ama.", { type: "person" });
		const declined = await item("They avoid their dad.", {
			origin: "inferred",
			status: "declined",
		});
		await profileWith([
			line("Ama, their sister.", [sister]),
			line("Distant from their dad.", [declined]),
		]);

		const result = await view();

		expect(result?.profile).toMatchObject({
			calibration: "Short replies land best.",
			version: 3,
			writerVersion: "profile-v1-test",
		});
		expect(result?.profile?.lines).toEqual([
			expect.objectContaining({
				evidence: [sister],
				section: "people",
				shown: true,
				text: "Ama, their sister.",
			}),
			expect.objectContaining({
				evidence: [declined],
				shown: false,
				text: "Distant from their dad.",
			}),
		]);
	});

	it("shows emotional signatures with the sessions they cite, and whether readers see them", async () => {
		const [a, b] = [await session(), await session()];
		const signature = (text: string, runAt: number) =>
			user.root.run((ctx) =>
				ctx.db.insert("signature_insights", {
					citedSessionIds: [a, b],
					emotionalProfileId: user.profileId,
					runAt,
					text,
					writtenAt: Date.now(),
				})
			);
		await signature("Relief tends to follow a walk.", Date.now());
		for (let i = 1; i <= 6; i++) {
			await signature(`Older ${i}.`, Date.now() - i);
		}

		const free = await view();
		expect(free?.signatures[0]).toEqual({
			sessionIds: [a, b],
			shown: false,
			text: "Relief tends to follow a walk.",
			writtenAt: Date.now(),
		});
		expect(free?.sessions.map((s) => s.id)).toEqual(
			expect.arrayContaining([a, b])
		);

		plus.on = true;
		const shown = (await view())?.signatures.map((s) => [s.text, s.shown]);
		expect(shown?.[0]).toEqual(["Relief tends to follow a walk.", true]);
		expect(shown?.at(-1)).toEqual(["Older 6.", false]);
	});

	it("shows an expired item, held by no reader", async () => {
		const expired = await item("An interview on Thursday.", {
			expiresAt: Date.now() - 1,
		});

		const shown = (await view())?.chains[0]?.versions[0];

		expect(shown).toMatchObject({
			expiresAt: Date.now() - 1,
			id: expired,
			inReach: false,
		});
	});

	it("says when it read fewer items than memory keeps", async () => {
		const sessionId = await session();
		await user.root.run(async (ctx) => {
			for (let i = 0; i < 500; i++) {
				await ctx.db.insert("memory_items", {
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					importance: 0.5,
					lastSeenAt: Date.now(),
					latest: true,
					origin: "stated",
					sessionId,
					sightings: 1,
					source: { kind: "session" },
					status: "suggested",
					text: `Item ${i}.`,
					type: "fact",
					version: 1,
				});
			}
		});

		const capped = await view();
		expect(capped?.itemsCapped).toBe(true);
		expect(shownIds(capped)).toHaveLength(500);
	});
});

describe("viewUserMemory: what it never shows", () => {
	it("shows none of their kit tools, so never who installed which kit (#1189)", async () => {
		const own = await item("Their dog is Max.");
		await seedKitTools(user.root, user.profileId, 3);

		expect(shownIds(await view())).toEqual([own]);
	});

	it("hides a forgotten item inside its undo window, every version and every line citing it", async () => {
		const sessionId = await session();
		const first = await item("Their dog is Max.", { latest: false, sessionId });
		const newest = await item("Their dog is Rex.", {
			chainId: first,
			sessionId,
			version: 2,
		});
		const kept = await item("They work nights.");
		await profileWith([
			line("A dog called Rex.", [newest]),
			line("Rex, and nights at work.", [newest, kept]),
			line("Night shifts.", [kept]),
		]);

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: newest,
		});
		const hidden = await view();

		expect(shownIds(hidden)).toEqual([kept]);
		expect(hidden?.profile?.lines.map((l) => l.text)).toEqual([
			"Night shifts.",
		]);
		expect(JSON.stringify(hidden)).not.toMatch(HIDDEN_PET_NAMES);

		await user.t.mutation(api.memory.remember.undoForget, { forgetId });
		expect(shownIds(await view())).toEqual(
			expect.arrayContaining([newest, first, kept])
		);
	});

	it("never shows an item resting on a crisis session, or a line or insight citing one", async () => {
		const crisis = await session({ safeguardLevel: "crisis" });
		const fromCrisis = await item("Said in crisis.", { sessionId: crisis });
		const calm = await item("Their sister is Ama.");
		await profileWith([line("From the crisis.", [fromCrisis])]);
		const calmSession = await session();
		await user.root.run((ctx) =>
			ctx.db.insert("signature_insights", {
				citedSessionIds: [crisis, calmSession],
				emotionalProfileId: user.profileId,
				runAt: Date.now(),
				text: "Cites a crisis.",
				writtenAt: Date.now(),
			})
		);

		const result = await view();

		expect(shownIds(result)).toEqual([calm]);
		expect(result?.profile?.lines).toEqual([]);
		expect(result?.signatures).toEqual([]);
		expect(result?.sessions.map((s) => s.id)).not.toContain(crisis);
	});

	it("shows nothing of their memory while personal memory is off", async () => {
		const sister = await item("Their sister is Ama.");
		await profileWith([line("Ama.", [sister])]);
		await setMemory(false);

		const result = await view();

		expect(result).toEqual({
			chains: [],
			followUps: [],
			followUpsCapped: false,
			itemsCapped: false,
			personalMemory: false,
			profile: null,
			sessions: [],
			signatures: [],
		});
	});
});

describe("viewUserMemory: follow-ups and their outcome events (#1114)", () => {
	it("shows a kit's tool a follow-up credited as a kit item, never by name (#1189)", async () => {
		const [kitTool] = await seedKitTools(user.root, user.profileId, 1, {
			text: "Box breathing",
			whenToUse: "When it all gets loud",
		});
		if (!kitTool) {
			throw new Error("no kit tool");
		}
		const own = await item("A walk helps them.", { type: "tool" });
		const startedOn = await followUp();
		const cardId = await followUp({
			helpedPick: { at: Date.now(), itemId: kitTool },
			toolStarted: { at: Date.now() - 5000, itemId: kitTool },
		});
		await outcome(cardId, kitTool, {
			replaced: { itemId: own, startedCardId: startedOn },
		});
		const swapped = await followUp();
		await outcome(swapped, own, {
			replaced: { itemId: kitTool, startedCardId: startedOn },
		});

		const shown = (await view())?.followUps ?? [];
		const byId = new Map(shown.map((f) => [f.id, f]));

		expect(byId.get(cardId)).toMatchObject({
			outcomes: [
				{
					replaced: { item: expect.objectContaining({ id: own }) },
					tool: { kit: true },
				},
			],
			picked: { item: { kit: true } },
			started: { item: { kit: true } },
		});
		expect(byId.get(swapped)?.outcomes[0]?.replaced?.item).toEqual({
			kit: true,
		});
		expect(JSON.stringify(shown)).not.toContain("Box breathing");
		expect(JSON.stringify(shown)).not.toContain(kitTool);
	});

	it("lists a follow-up's anchor kind, anchored item, questions and answer beside the outcome event it recorded", async () => {
		const sessionId = await session();
		const walk = await item("A walk round the block helps them settle.", {
			sessionId,
			tool: {
				name: "a walk round the block",
				steps: [],
				whenToUse: "When it gets loud.",
			},
			type: "tool",
		});
		const cardId = await followUp({
			anchorAnswer: "helped",
			anchorItemId: walk,
			anchorKind: "tool",
			anchorQuestion: "Did the walk round the block help again?",
			sessionId,
			userResponse: "lighter",
		});
		const eventId = await outcome(cardId, walk, {
			importance: 0.7,
			weightBefore: 0.6,
		});

		const result = await view();

		expect(result?.followUps).toEqual([
			{
				anchor: {
					item: {
						id: walk,
						inReach: true,
						latest: true,
						origin: "stated",
						text: "A walk round the block helps them settle.",
						type: "tool",
						version: 1,
					},
					itemStored: true,
					kind: "tool",
					questions: { before: "Did the walk round the block help again?" },
					touchesCare: false,
				},
				anchorAnswer: "helped",
				createdAt: Date.now(),
				escalationDerived: false,
				id: cardId,
				outcomes: [
					{
						answer: "lighter",
						at: Date.now(),
						id: eventId,
						tool: expect.objectContaining({ id: walk, type: "tool" }),
						weightAfter: 0.7,
						weightBefore: 0.6,
					},
				],
				resolvedAt: Date.now(),
				response: "lighter",
				sessionId,
				status: "resolved",
				tier: "standard",
			},
		]);
		expect(result?.followUpsCapped).toBe(false);
		expect(result?.sessions.map((s) => s.id)).toContain(sessionId);
		expect(JSON.stringify(result?.followUps)).not.toContain(
			"How is the week sitting"
		);
	});

	it("shows a card from before anchors as its mirror, and a feeling answer with no anchor answer", async () => {
		const old = await followUp({ userResponse: "still_here" });
		const anchored = await item("Their brother Kofi moved back home.", {
			type: "person",
		});
		const felt = await followUp({
			anchorItemId: anchored,
			anchorKind: "told_item",
			anchorQuestion: "How are things with Kofi since he moved back?",
			userResponse: "heavier",
		});
		const waiting = await followUp({
			resolvedAt: undefined,
			status: "pending",
			userResponse: undefined,
		});

		const byId = new Map((await view())?.followUps.map((f) => [f.id, f]) ?? []);

		expect(byId.get(old)).toMatchObject({
			anchor: { item: null, itemStored: false, questions: null },
			response: "still_here",
		});
		expect(byId.get(old)?.anchor.kind).toBeUndefined();
		expect(byId.get(old)?.anchorAnswer).toBeUndefined();
		expect(byId.get(felt)).toMatchObject({
			anchor: {
				item: expect.objectContaining({ id: anchored }),
				kind: "told_item",
			},
			outcomes: [],
			response: "heavier",
		});
		expect(byId.get(felt)?.anchorAnswer).toBeUndefined();
		expect(byId.get(waiting)).toMatchObject({ status: "pending" });
		expect(byId.get(waiting)?.response).toBeUndefined();
	});

	it("shows an event anchor's day and both its questions", async () => {
		const viva = await item("Their dissertation viva is on 17 December.", {
			type: "upcoming_event",
		});
		const cardId = await followUp({
			anchorAnswer: "went_well",
			anchorDate: "2026-12-17",
			anchorItemId: viva,
			anchorKind: "event",
			anchorQuestion: "How are you feeling about the viva?",
			anchorQuestionAfter: "How did the viva go?",
		});

		const shown = (await view())?.followUps.find((f) => f.id === cardId);

		expect(shown?.anchor).toMatchObject({
			date: "2026-12-17",
			kind: "event",
			questions: {
				after: "How did the viva go?",
				before: "How are you feeling about the viva?",
			},
		});
		expect(shown?.anchorAnswer).toBe("went_well");
	});

	it("shows a What helped? pick that replaced the guess, the pick they undid, the I'll do it spent, and an old event with no weight before", async () => {
		const guess = await item("Breathing slowly helps them.", {
			tool: {
				name: "slow breathing",
				steps: [],
				whenToUse: "When it gets loud.",
			},
			type: "tool",
		});
		const picked = await item("Calling their sister helps.", {
			tool: {
				name: "calling their sister",
				steps: [],
				whenToUse: "When it gets loud.",
			},
			type: "tool",
		});
		const undone = await item("Music on the bus helps.", { type: "tool" });
		const startedOn = await followUp();
		const cardId = await followUp({
			helpedPick: { at: Date.now(), itemId: picked },
			helpedPickUndone: { at: Date.now() - 1000, itemId: undone },
			toolStarted: { at: Date.now() - 5000, itemId: guess },
		});
		await outcome(cardId, picked, {
			replaced: { itemId: guess, startedCardId: startedOn },
			startedCardId: startedOn,
		});
		const oldCard = await followUp();
		await outcome(oldCard, guess, {
			answer: "heavier",
			importance: 0.45,
			weightBefore: undefined,
		});

		const byId = new Map((await view())?.followUps.map((f) => [f.id, f]) ?? []);

		expect(byId.get(cardId)).toMatchObject({
			outcomes: [
				{
					replaced: {
						item: expect.objectContaining({ id: guess }),
						spentStart: true,
					},
					spentStartOf: startedOn,
					tool: expect.objectContaining({ id: picked }),
				},
			],
			picked: { item: expect.objectContaining({ id: picked }) },
			started: {
				at: Date.now() - 5000,
				item: expect.objectContaining({ id: guess }),
			},
			undone: {
				at: Date.now() - 1000,
				item: expect.objectContaining({ id: undone }),
			},
		});
		const old = byId.get(oldCard)?.outcomes[0];
		expect(old).toMatchObject({ answer: "heavier", weightAfter: 0.45 });
		expect(old?.weightBefore).toBeUndefined();
	});

	it("shows an anchored item forgotten or purged since as gone, without its words or the question that named it", async () => {
		const ama = await item("Their sister Ama is moving abroad.", {
			type: "person",
		});
		const forgotten = await followUp({
			anchorAnswer: "harder",
			anchorItemId: ama,
			anchorKind: "told_item",
			anchorQuestion: "How are things with Ama since?",
		});
		await outcome(forgotten, ama);
		const opening = await item("Their Kilnhouse opening is on 17 December.", {
			type: "upcoming_event",
		});
		const forgottenEvent = await followUp({
			anchorDate: "2026-12-17",
			anchorItemId: opening,
			anchorKind: "event",
			anchorQuestion: "How are you feeling about the Kilnhouse opening?",
			anchorQuestionAfter: "How did the Kilnhouse opening go?",
		});
		const run = await item("A run by the canal clears their head.", {
			type: "tool",
		});
		const purged = await followUp({
			anchorItemId: run,
			anchorKind: "tool",
			anchorQuestion: "Did the canal run help again?",
		});
		await user.t.mutation(api.memory.remember.forget, { itemId: ama });
		await user.t.mutation(api.memory.remember.forget, { itemId: opening });
		await user.root.run((ctx) => ctx.db.delete("memory_items", run));

		const result = await view();
		const byId = new Map(result?.followUps.map((f) => [f.id, f]) ?? []);

		expect(byId.get(forgotten)).toMatchObject({
			anchor: {
				item: null,
				itemStored: true,
				kind: "told_item",
				questions: null,
			},
			anchorAnswer: "harder",
			outcomes: [expect.objectContaining({ tool: null })],
		});
		expect(byId.get(purged)).toMatchObject({
			anchor: { item: null, itemStored: true, kind: "tool", questions: null },
		});
		expect(byId.get(forgottenEvent)?.anchor).toEqual({
			item: null,
			itemStored: true,
			kind: "event",
			questions: null,
			touchesCare: false,
		});
		expect(JSON.stringify(result)).not.toMatch(PRIVATE_DETAILS);
	});

	it("shows an anchor that touches their care, marked so: staff see items here", async () => {
		const scan = await item("Their kidney scan is on Friday.", {
			type: "upcoming_event",
		});
		const cardId = await followUp({
			anchorItemId: scan,
			anchorKind: "event",
			anchorQuestion: "How are you feeling about the kidney scan?",
			anchorQuestionAfter: "How did the kidney scan go?",
		});

		const shown = (await view())?.followUps.find((f) => f.id === cardId);

		expect(shown?.anchor).toMatchObject({
			questions: { before: "How are you feeling about the kidney scan?" },
			touchesCare: true,
		});
	});

	it("never shows an acute follow-up or one about a crisis, private Talk or unkept session, nor what they recorded", async () => {
		const crisis = await session({ safeguardLevel: "crisis" });
		const unkept = await session({ kept: false });
		const elevatedTalk = await session({
			entryType: "talk",
			safeguardLevel: "elevated",
		});
		const tool = await item("Cold water on their face helps.", {
			type: "tool",
		});
		const acute = await followUp({ tier: "acute" });
		const aboutCrisis = await followUp({ sessionId: crisis });
		const aboutUnkept = await followUp({ sessionId: unkept });
		const aboutTalk = await followUp({ sessionId: elevatedTalk });
		await outcome(aboutCrisis, tool);
		const calm = await followUp();

		const result = await view();

		expect(result?.followUps.map((f) => f.id)).toEqual([calm]);
		expect(result?.followUps.map((f) => f.id)).not.toEqual(
			expect.arrayContaining([acute, aboutCrisis, aboutUnkept, aboutTalk])
		);
		expect(result?.sessions.map((s) => s.id)).not.toContain(crisis);
	});

	it("starts fresh once memory is turned back on: no follow-up about a session from before", async () => {
		const before = await followUp();
		await setMemory(false);
		vi.advanceTimersByTime(60_000);
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					personalMemoryEnabled: true,
					personalMemoryResumedAt: Date.now(),
				});
			}
		});
		vi.advanceTimersByTime(60_000);
		const after = await followUp();

		const shown = (await view())?.followUps.map((f) => f.id);

		expect(shown).toEqual([after]);
		expect(shown).not.toContain(before);
	});

	it("reads the newest 50 and says when there are more", async () => {
		for (let i = 0; i < 51; i++) {
			vi.setSystemTime(Date.UTC(2026, 11, 12, 12) + i);
			await followUp();
		}

		const result = await view();

		expect(result?.followUps).toHaveLength(50);
		expect(result?.followUpsCapped).toBe(true);
		expect(result?.followUps[0]?.createdAt).toBe(
			Date.UTC(2026, 11, 12, 12) + 50
		);
	});

	it("with exactly 50, shows them all and says none were left out", async () => {
		for (let i = 0; i < 50; i++) {
			vi.setSystemTime(Date.UTC(2026, 11, 12, 12) + i);
			await followUp();
		}

		const result = await view();

		expect(result?.followUps).toHaveLength(50);
		expect(result?.followUpsCapped).toBe(false);
	});

	it("says none were left out when the one past 50 is a card it never shows", async () => {
		vi.setSystemTime(Date.UTC(2026, 11, 12, 11));
		await followUp({ tier: "acute" });
		for (let i = 0; i < 50; i++) {
			vi.setSystemTime(Date.UTC(2026, 11, 12, 12) + i);
			await followUp();
		}

		const result = await view();

		expect(result?.followUps).toHaveLength(50);
		expect(result?.followUpsCapped).toBe(false);
	});

	it("says none were left out when exactly the 200 cards it looks through are all it has", async () => {
		for (let i = 0; i < 150; i++) {
			vi.setSystemTime(Date.UTC(2026, 11, 12, 11) + i);
			await followUp({ tier: "acute" });
		}
		for (let i = 0; i < 50; i++) {
			vi.setSystemTime(Date.UTC(2026, 11, 12, 12) + i);
			await followUp();
		}

		const result = await view();

		expect(result?.followUps).toHaveLength(50);
		expect(result?.followUpsCapped).toBe(false);
	});

	it("shows the newest 50 it may show, reading past hidden ones", async () => {
		vi.setSystemTime(Date.UTC(2026, 11, 12, 11));
		const oldest = await followUp();
		for (let i = 0; i < 49; i++) {
			vi.setSystemTime(Date.UTC(2026, 11, 12, 12) + i);
			await followUp();
		}
		vi.setSystemTime(Date.UTC(2026, 11, 12, 13));
		await followUp({ tier: "acute" });

		const result = await view();

		expect(result?.followUps).toHaveLength(50);
		expect(result?.followUps.map((f) => f.id)).toContain(oldest);
		expect(result?.followUpsCapped).toBe(false);
	});

	it("writes one audit row per look, with follow-ups to show or none", async () => {
		expect((await view())?.followUps).toEqual([]);
		await followUp();
		expect((await view())?.followUps).toHaveLength(1);

		const rows = await user.root.run((ctx) =>
			ctx.db.query("admin_audit_log").take(5)
		);
		expect(rows).toEqual([
			expect.objectContaining({
				action: "memory_viewed",
				targetClerkUserId: clerkIdOf(1),
			}),
			expect.objectContaining({
				action: "memory_viewed",
				targetClerkUserId: clerkIdOf(1),
			}),
		]);
	});
});

describe("the gate's admin exception", () => {
	it("gives every version and declined item to the admin reader alone", async () => {
		await item("Their sister is Ama.");
		// Loaded here: a static import would load the mocked modules before
		// their factories' helpers.
		const { adminMemory, memoryAccess } = await import("../memory/gate");
		const asReader = (reader: "admin" | "mirror" | "rememberScreen") =>
			user.root.run(async (ctx) =>
				adminMemory(ctx, await memoryAccess(ctx, user.profileId, reader))
			);

		await expect(asReader("admin")).resolves.toMatchObject({
			items: [expect.objectContaining({ inReach: true })],
		});
		await expect(asReader("mirror")).rejects.toThrow("admin reader");
		await expect(asReader("rememberScreen")).rejects.toThrow("admin reader");
	});
});
