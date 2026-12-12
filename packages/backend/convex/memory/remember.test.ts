// @vitest-environment edge-runtime
/**
 * What Xolace remembers (#1080, ADR 0012), through the screen's public
 * functions: a user sees their memory items, grouped and marked as theirs or
 * a guess, and confirms, declines, corrects or forgets one. Each test asserts
 * on what the screen or another reader gets back. Episodes are ingested for
 * real; RAG is the in-memory fake, whose "meaning" is shared words. The
 * forget workflow's start and cancel are faked: its steps run here as it
 * would run them.
 */
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { ERROR_CODES } from "../lib/shared";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";
import { openMemory, recall, rememberedItems } from "./gate";
import { itemKey } from "./items";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** The forget workflow's starts and cancels: its body runs below, by hand. */
const flows = vi.hoisted(() => ({ cancelled: [] as string[], started: 0 }));
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => `wf_${++flows.started}` as never;
		cancel = async (_ctx: unknown, id: string) => {
			flows.cancelled.push(id);
		};
	}
	return { ...real, WorkflowManager };
});

/** What the extraction model "returns". */
const model = vi.hoisted(() => ({ reply: '{"items":[]}' }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async () => ({
				content: [{ text: model.reply, type: "text" }],
				id: "msg_test",
				usage: { input_tokens: 10, output_tokens: 10 },
			}),
		},
	}),
}));

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 10, 16, 12);

const KOFI_SAID = "My brother Kofi moved to Accra last spring";
const VENT = `Work was loud again. ${KOFI_SAID}. The bus was late.`;
const KOFI = "Their brother Kofi lives in Accra.";

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	store.clear();
	flows.cancelled = [];
	model.reply = '{"items":[]}';
	user = await asNewUser();
});

afterEach(() => {
	vi.useRealTimers();
});

/** A finished session, embedded as an episode. */
async function moment(
	rawInput: string,
	session: Partial<Doc<"sessions">> = {},
	who: SeededUser = user
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(who.root, who.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput,
		state: "completed",
		...session,
	});
	await seedMetadata(who.root, sessionId, who.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
	});
	await who.root.action(internal.episodicMemory.ingestSession, { sessionId });
	return sessionId;
}

/** A memory item resting on `sessionId`, in the store and the item lane. */
async function taught(
	sessionId: Id<"sessions">,
	text: string,
	item: Partial<Doc<"memory_items">> = {},
	who: SeededUser = user
): Promise<Id<"memory_items">> {
	const id = await who.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: who.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			quote: KOFI_SAID,
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "person",
			version: 1,
			...item,
		})
	);
	store.set(`${who.profileId}|${itemKey(id)}`, {
		filterValues: [{ name: "status", value: "item" }],
		key: itemKey(id),
		namespace: who.profileId,
		text,
	});
	return id;
}

/** A guess: Xolace inferred it, and nobody asked them yet. */
const guess = (sessionId: Id<"sessions">, text: string) =>
	taught(sessionId, text, {
		origin: "inferred",
		quote: undefined,
		type: "fact",
	});

const screen = () => user.t.query(api.memory.remember.list, {});

/** What another reader (the mirror) holds of their items. */
const heldByReaders = () =>
	user.root.run(async (ctx) =>
		rememberedItems(
			ctx,
			(await openMemory(ctx, user.profileId, "mirror")).access
		)
	);

const recalled = async (query: string) => {
	const { access } = await user.root.run((ctx) =>
		openMemory(ctx, user.profileId, "mirror")
	);
	return (await user.root.action((ctx) => recall(ctx, access, { query })))
		.matches;
};

/** The episode text the store holds for a session. */
const episodeText = (sessionId: Id<"sessions">) =>
	store.get(`${user.profileId}|${sessionId}`)?.text ?? "";

/** Run the forget workflow's rebuild, as its steps do. */
const rebuild = (sessionIds: Id<"sessions">[]) =>
	user.root.action(internal.memory.purge.retryEpisodes, {
		failedTries: 0,
		sessionIds,
	});

const codeOf = (error: unknown) =>
	error instanceof ConvexError ? (error.data as { code?: string }).code : null;

describe("the screen", () => {
	it("lists their items, grouped, each marked as theirs or a guess", async () => {
		const session = await moment(VENT);
		await taught(session, KOFI);
		await guess(session, "Work weighs on them most on Sundays.");

		const { items, personalMemory } = await screen();

		expect(personalMemory).toBe(true);
		expect(items).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					group: "people",
					mark: "told",
					text: KOFI,
					waiting: false,
				}),
				expect.objectContaining({
					group: "weighs",
					mark: "guess",
					text: "Work weighs on them most on Sundays.",
					waiting: true,
				}),
			])
		);
	});

	it("counts the guesses waiting for them, for a quiet badge", async () => {
		const session = await moment(VENT);
		await taught(session, KOFI);
		await guess(session, "Work weighs on them most on Sundays.");
		await guess(session, "They want a quieter job.");

		expect(await user.t.query(api.memory.remember.waiting, {})).toBe(2);
		expect((await screen()).waiting).toBe(2);
	});

	it("shows only what the gate lets a reader see", async () => {
		const session = await moment(VENT);
		const crisis = await moment("I can't do this anymore.", {
			safeguardLevel: "crisis",
		});
		await taught(crisis, "Their sister is Ama.");
		await taught(session, "They hate mornings.", { status: "declined" });
		await taught(session, "Their brother lives in Kumasi.", { latest: false });
		const other = await asNewUser(2, user.root);
		await taught(await moment("Hi.", {}, other), "Their dog is Bo.", {}, other);
		await taught(session, KOFI);

		expect((await screen()).items.map((i) => i.text)).toEqual([KOFI]);
	});

	it("shows nothing with personal memory off", async () => {
		await taught(await moment(VENT), KOFI);
		await user.root.run(async (ctx) => {
			const preferences = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (preferences) {
				await ctx.db.patch("preferences", preferences._id, {
					personalMemoryEnabled: false,
				});
			}
		});

		expect(await screen()).toMatchObject({
			items: [],
			personalMemory: false,
			waiting: 0,
		});
	});

	it("is only for someone signed in", async () => {
		await expect(
			asUnauthed().query(api.memory.remember.list, {})
		).rejects.toThrow();
	});
});

describe("confirm and decline", () => {
	it("confirming a guess lets Xolace say it as theirs", async () => {
		const id = await guess(await moment(VENT), "They want a quieter job.");

		await user.t.mutation(api.memory.remember.confirm, { itemId: id });

		expect((await heldByReaders()).find((i) => i.id === id)?.told).toBe(true);
		expect((await screen()).items[0]).toMatchObject({
			mark: "told",
			waiting: false,
		});
	});

	it("declining a guess takes it from every reader", async () => {
		const id = await guess(await moment(VENT), "They want a quieter job.");

		await user.t.mutation(api.memory.remember.decline, { itemId: id });

		expect(await heldByReaders()).toEqual([]);
		expect((await screen()).items).toEqual([]);
	});

	it("never acts on someone else's item", async () => {
		const other = await asNewUser(2, user.root);
		const theirs = await taught(
			await moment("Hi.", {}, other),
			"Their dog is Bo.",
			{ origin: "inferred", quote: undefined },
			other
		);

		for (const fn of [
			api.memory.remember.confirm,
			api.memory.remember.decline,
			api.memory.remember.forget,
		]) {
			const error = await user.t
				.mutation(fn, { itemId: theirs })
				.catch((e: unknown) => e);
			expect(codeOf(error)).toBe(ERROR_CODES.memoryItemGone);
		}
		const correcting = await user.t
			.mutation(api.memory.remember.correct, {
				itemId: theirs,
				text: "Their dog is Rex.",
			})
			.catch((e: unknown) => e);
		expect(codeOf(correcting)).toBe(ERROR_CODES.memoryItemGone);
		const { forgetId } = await other.t.mutation(api.memory.remember.forget, {
			itemId: theirs,
		});
		expect(
			await user.t.mutation(api.memory.remember.undoForget, { forgetId })
		).toBe(false);
		expect((await other.t.query(api.memory.remember.list)).forgotten).toEqual([
			expect.objectContaining({ id: forgetId }),
		]);
		await other.t.mutation(api.memory.remember.undoForget, { forgetId });
		const held = await other.root.run(async (ctx) =>
			rememberedItems(
				ctx,
				(await openMemory(ctx, other.profileId, "mirror")).access
			)
		);
		expect(held).toEqual([expect.objectContaining({ told: false })]);
	});
});

describe("correct", () => {
	it("keeps a new version, and every reader sees only it", async () => {
		const id = await taught(await moment(VENT), KOFI);

		await user.t.mutation(api.memory.remember.correct, {
			itemId: id,
			text: "Their brother Kofi lives in Kumasi.",
		});

		const held = await heldByReaders();
		expect(held).toEqual([
			expect.objectContaining({
				text: "Their brother Kofi lives in Kumasi.",
				told: true,
				version: 2,
			}),
		]);
		expect((await screen()).items.map((i) => i.text)).toEqual([
			"Their brother Kofi lives in Kumasi.",
		]);
		const old = await user.root.run((ctx) => ctx.db.get("memory_items", id));
		expect(old?.latest).toBe(false);
	});

	it("refuses what memory never keeps: numbers and addresses", async () => {
		const id = await taught(await moment(VENT), KOFI);

		const error = await user.t
			.mutation(api.memory.remember.correct, {
				itemId: id,
				text: "Kofi's number is 0244 123 456.",
			})
			.catch((e: unknown) => e);

		expect(codeOf(error)).toBe(ERROR_CODES.memoryCorrectionRefused);
		expect((await screen()).items.map((i) => i.text)).toEqual([KOFI]);
	});

	it("refuses an empty correction", async () => {
		const id = await taught(await moment(VENT), KOFI);
		const error = await user.t
			.mutation(api.memory.remember.correct, { itemId: id, text: "   " })
			.catch((e: unknown) => e);
		expect(codeOf(error)).toBe(ERROR_CODES.memoryCorrectionRefused);
	});
});

describe("forget", () => {
	it("hides the item from every reader at once", async () => {
		const session = await moment(VENT);
		const id = await taught(session, KOFI);
		await moment("Rain all day, stayed in and read a book.");

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});

		const shown = await screen();
		expect(shown.items).toEqual([]);
		expect(shown.forgotten).toEqual([
			expect.objectContaining({ id: forgetId, text: KOFI }),
		]);
		expect(await heldByReaders()).toEqual([]);
		const matches = await recalled("Kofi lives in Accra");
		expect(matches.every((m) => m.item?.text !== KOFI)).toBe(true);
	});

	it("takes its words out of the episode they came from", async () => {
		const session = await moment(VENT);
		const id = await taught(session, KOFI);
		expect(episodeText(session)).toContain("Kofi");

		await user.t.mutation(api.memory.remember.forget, { itemId: id });
		await rebuild([session]);

		expect(episodeText(session)).not.toContain("Kofi");
		expect(episodeText(session)).toContain("The bus was late.");
	});

	it("can be undone within seven days, words and all", async () => {
		const session = await moment(VENT);
		const id = await taught(session, KOFI);
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});
		await rebuild([session]);
		vi.setSystemTime(NOW + 6 * DAY);

		expect(
			await user.t.mutation(api.memory.remember.undoForget, { forgetId })
		).toBe(true);
		await rebuild([session]);

		expect(flows.cancelled).toHaveLength(1);
		expect((await screen()).items.map((i) => i.text)).toEqual([KOFI]);
		expect((await screen()).forgotten).toEqual([]);
		expect(await heldByReaders()).toEqual([
			expect.objectContaining({ text: KOFI }),
		]);
		expect(episodeText(session)).toContain("Kofi");
	});

	it("leaves nothing of it after seven days but the do-not-record entry", async () => {
		const session = await moment(VENT);
		const first = await taught(session, "Their brother Kofi lives in Kumasi.");
		await user.t.mutation(api.memory.remember.correct, {
			itemId: first,
			text: KOFI,
		});
		const id = (await heldByReaders())[0]?.id;
		if (!id) {
			throw new Error("no corrected item");
		}
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});
		vi.setSystemTime(NOW + 7 * DAY);

		const rebuilt = await user.root.mutation(
			internal.memory.forget.purgeForgotten,
			{ forgetId }
		);
		await rebuild(rebuilt);

		const left = await user.root.run(async (ctx) => ({
			doNotRecord: await ctx.db
				.query("memory_do_not_record")
				.withIndex("by_emotionalProfileId", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect(),
			forget: await ctx.db.get("memory_forgets", forgetId),
			items: await ctx.db
				.query("memory_items")
				.withIndex("by_emotionalProfileId_and_latest", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect(),
		}));
		expect(left.items).toEqual([]);
		expect(left.forget).toBeNull();
		expect(left.doNotRecord).toEqual([
			expect.objectContaining({ itemText: KOFI, text: KOFI_SAID }),
		]);
		// No longer undoable: it stays on the list for good.
		expect(left.doNotRecord[0]?.forgetId).toBeUndefined();
		expect([...store.keys()].some((k) => k.includes("item:"))).toBe(false);
		expect(episodeText(session)).not.toContain("Kofi");
		const matches = await recalled("Kofi Accra brother");
		expect(matches.every((m) => !m.text.includes("Kofi"))).toBe(true);
		expect(
			await user.t.mutation(api.memory.remember.undoForget, { forgetId })
		).toBe(false);
	});

	it("goes with memory off, leaving its do-not-record entry", async () => {
		const id = await taught(await moment(VENT), KOFI);
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});

		await user.root.mutation(internal.memory.items.dropItemsForMemoryOff, {
			emotionalProfileId: user.profileId,
		});

		const left = await user.root.run(async (ctx) => ({
			entries: await ctx.db
				.query("memory_do_not_record")
				.withIndex("by_emotionalProfileId", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect(),
			forget: await ctx.db.get("memory_forgets", forgetId),
			item: await ctx.db.get("memory_items", id),
		}));
		expect(left.forget).toBeNull();
		expect(left.item).toBeNull();
		expect(left.entries).toHaveLength(1);
		expect(
			await user.root.mutation(internal.memory.forget.purgeForgotten, {
				forgetId,
			})
		).toEqual([]);
	});

	it("is never learned again from the same session", async () => {
		const session = await moment(VENT);
		const id = await taught(session, KOFI);
		await user.t.mutation(api.memory.remember.forget, { itemId: id });
		// The session read again, as a backfill would read it.
		await user.root.run(async (ctx) => {
			for (const mark of await ctx.db
				.query("memory_item_extractions")
				.withIndex("by_sessionId", (q) => q.eq("sessionId", session))
				.collect()) {
				await ctx.db.delete("memory_item_extractions", mark._id);
			}
		});
		model.reply = JSON.stringify({
			items: [
				{
					importance: "high",
					origin: "stated",
					quote: KOFI_SAID,
					session: 1,
					text: "Their brother Kofi moved to Accra.",
					type: "person",
				},
			],
		});

		await user.root.action(internal.memory.items.extractForUser, {
			profileId: user.profileId,
			sessionIds: [session],
		});

		expect(await heldByReaders()).toEqual([]);
		expect((await screen()).items).toEqual([]);
	});
});
