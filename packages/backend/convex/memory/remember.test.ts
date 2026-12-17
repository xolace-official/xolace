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
import workpoolTest from "@convex-dev/workpool/test";
import type { FunctionReturnType } from "convex/server";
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
// Account deletion forgets their push tokens; that component isn't mounted here.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));

/** The forget workflow's starts and cancels: its body runs below, by hand. */
const flows = vi.hoisted(() => ({ cancelled: [] as string[], started: 0 }));
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = () => {
			flows.started += 1;
			return Promise.resolve(`wf_${flows.started}` as never);
		};
		cancel = (_ctx: unknown, id: string) => {
			flows.cancelled.push(id);
			return Promise.resolve();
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
	workpoolTest.register(user.root, "memoryWork");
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
			(await openMemory(ctx, user.profileId, "mirror", Date.now())).access,
			Date.now()
		)
	);

const recalled = async (query: string) => {
	const { access } = await user.root.run((ctx) =>
		openMemory(ctx, user.profileId, "mirror", Date.now())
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

	it("lists an upcoming event under what is coming up (#1084)", async () => {
		const session = await moment(VENT);
		await taught(
			session,
			"They have a job interview on Thursday 17 December.",
			{
				event: { date: "2026-12-17" },
				type: "upcoming_event",
			}
		);

		expect((await screen()).items).toEqual([
			expect.objectContaining({
				correctable: false,
				group: "coming_up",
				mark: "told",
			}),
		]);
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

describe("the screen past its first hundred items", () => {
	/** Every item the screen can page to, as the app reads it. */
	async function everyPage() {
		const ids: Id<"memory_items">[] = [];
		let cursor: string | null = null;
		for (;;) {
			const read: FunctionReturnType<typeof api.memory.remember.itemsPage> =
				await user.t.query(api.memory.remember.itemsPage, {
					paginationOpts: { cursor, numItems: 50 },
				});
			ids.push(...read.page.map((i) => i.id));
			if (read.isDone) {
				return ids;
			}
			cursor = read.continueCursor;
		}
	}

	it("pages to every item through the gate, the oldest included", async () => {
		const session = await moment(VENT);
		const oldest = await taught(session, KOFI);
		for (let n = 1; n < 130; n++) {
			await taught(session, `They mentioned thing ${n}.`);
		}
		const forgotten = await taught(session, "Their manager is Dana.");
		await user.t.mutation(api.memory.remember.forget, { itemId: forgotten });

		const ids = await everyPage();

		expect(ids).toHaveLength(130);
		expect(ids).toContain(oldest);
		expect(ids).not.toContain(forgotten);
		// Old builds still read only the newest hundred, as before.
		expect((await screen()).items.map((i) => i.id)).not.toContain(oldest);
		const overview = await user.t.query(api.memory.remember.overview, {});
		expect(overview.personalMemory).toBe(true);
		expect(overview.forgotten).toEqual([
			expect.objectContaining({ text: "Their manager is Dana." }),
		]);

		await user.t.mutation(api.memory.remember.decline, { itemId: oldest });
		expect(await everyPage()).not.toContain(oldest);
	});

	it("pages to nothing with personal memory off", async () => {
		const session = await moment(VENT);
		await taught(session, KOFI);
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (prefs) {
				await ctx.db.patch("preferences", prefs._id, {
					personalMemoryEnabled: false,
				});
			}
		});

		expect(await everyPage()).toEqual([]);
		const overview = await user.t.query(api.memory.remember.overview, {});
		expect(overview.personalMemory).toBe(false);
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
		expect(
			(await other.t.query(api.memory.remember.list, {})).forgotten
		).toEqual([expect.objectContaining({ id: forgetId })]);
		await other.t.mutation(api.memory.remember.undoForget, { forgetId });
		const held = await other.root.run(async (ctx) =>
			rememberedItems(
				ctx,
				(await openMemory(ctx, other.profileId, "mirror", Date.now())).access,
				Date.now()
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

	it("refuses a correction naming something on Never learn, and saves nothing", async () => {
		const id = await taught(await moment(VENT), KOFI);
		await user.root.run((ctx) =>
			ctx.db.insert("memory_do_not_record", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				text: "my ex",
			})
		);

		const error = await user.t
			.mutation(api.memory.remember.correct, {
				itemId: id,
				text: "My ex Jamie lives in Accra.",
			})
			.catch((e: unknown) => e);

		expect(codeOf(error)).toBe(ERROR_CODES.memoryCorrectionNeverLearn);
		expect((await screen()).items.map((i) => i.text)).toEqual([KOFI]);
		const versions = await user.root.run((ctx) =>
			ctx.db
				.query("memory_items")
				.withIndex("by_chainId", (q) => q.eq("chainId", id))
				.collect()
		);
		expect(versions).toEqual([]);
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

	it("keeps the words of a Talk since judged elevated off the do-not-record list", async () => {
		const talk = await moment(VENT);
		const id = await taught(talk, KOFI);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", talk, {
				entryType: "talk",
				safeguardLevel: "elevated",
			})
		);

		await user.t.mutation(api.memory.remember.forget, { itemId: id });

		const entries = await user.root.run((ctx) =>
			ctx.db.query("memory_do_not_record").collect()
		);
		expect(entries.map((e) => e.text)).toEqual([KOFI]);
	});

	it("hides and purges the newest version of a chain over a hundred long", async () => {
		const session = await moment(VENT);
		const root = await taught(session, KOFI, { latest: false });
		const newest = await user.root.run(async (ctx) => {
			const first = await ctx.db.get("memory_items", root);
			if (!first) {
				throw new Error("no root");
			}
			const { _creationTime, _id, ...fields } = first;
			let last = root;
			for (let n = 1; n <= 120; n++) {
				last = await ctx.db.insert("memory_items", {
					...fields,
					chainId: root,
					latest: n === 120,
					text: `${KOFI} (${n})`,
					version: n + 1,
				});
			}
			return last;
		});

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: newest,
		});

		expect((await screen()).items).toEqual([]);
		expect(await heldByReaders()).toEqual([]);
		await user.root.mutation(internal.memory.forget.purgeForgotten, {
			forgetId,
		});
		const left = await user.root.run((ctx) =>
			ctx.db
				.query("memory_items")
				.withIndex("by_chainId", (q) => q.eq("chainId", root))
				.collect()
		);
		expect(left).toEqual([]);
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

	it("ends the undo window at the client's now, not at the clock", async () => {
		const session = await moment(VENT);
		const id = await taught(session, KOFI);
		await user.t.mutation(api.memory.remember.forget, { itemId: id });
		const forgotten = async (now: number) =>
			(await user.t.query(api.memory.remember.overview, { now })).forgotten;

		expect(await forgotten(NOW + 6 * DAY)).toEqual([
			expect.objectContaining({ text: KOFI }),
		]);
		// The clock stays put; a client a week on can no longer undo it.
		expect(await forgotten(NOW + 7 * DAY)).toEqual([]);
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

const EX_SAID = "My ex Jamie texted me again";
const EX = "Jamie is their ex-partner.";
const EX_DOG = "They miss their ex's dog.";

/** Three items, two of them about their ex, from one vent. */
async function aboutTheirEx() {
	const session = await moment(
		`${EX_SAID}. I miss my ex's dog. ${KOFI_SAID}. The bus was late.`
	);
	return {
		dog: await taught(session, EX_DOG, { quote: undefined, type: "fact" }),
		ex: await taught(session, EX, { quote: EX_SAID }),
		kofi: await taught(session, KOFI),
		session,
	};
}

const preview = (text: string) =>
	user.t.query(api.memory.remember.previewTopic, { text });

describe("forget a topic", () => {
	it("previews exactly the items it would forget, and forgets nothing yet", async () => {
		const { dog, ex } = await aboutTheirEx();

		const shown = await preview("forget what I said about my ex");

		expect(shown.topic).toBe("my ex");
		expect(shown.items.map((i) => i.id).sort()).toEqual([dog, ex].sort());
		expect(shown.items).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ id: ex, mark: "told", text: EX }),
			])
		);
		expect((await screen()).items).toHaveLength(3);
		expect((await screen()).forgotten).toEqual([]);
	});

	it("previews an item older than the newest hundred", async () => {
		const { ex, session } = await aboutTheirEx();
		for (let n = 0; n < 120; n++) {
			await taught(session, `They had tea number ${n}.`, { quote: undefined });
		}

		const shown = await preview("my ex");

		expect(shown.items.map((i) => i.id)).toContain(ex);
	});

	it("forgets exactly the items they confirmed from the preview, as one forget", async () => {
		const { dog, ex, session } = await aboutTheirEx();
		await preview("my ex");
		// Said after the preview: on the topic, but never shown to them.
		const later = await taught(session, "Their ex moved to Leeds.", {
			quote: undefined,
		});

		const { forgetId } = await user.t.mutation(
			api.memory.remember.forgetTopic,
			{ itemIds: [ex], text: "forget what I said about my ex" }
		);

		const shown = await screen();
		expect(shown.items.map((i) => i.id)).toEqual(
			expect.arrayContaining([dog, later])
		);
		expect(shown.items.map((i) => i.text).sort()).toEqual(
			[EX_DOG, KOFI, "Their ex moved to Leeds."].sort()
		);
		expect(shown.forgotten).toEqual([
			expect.objectContaining({ id: forgetId, text: "my ex" }),
		]);
		expect((await heldByReaders()).map((i) => i.id)).not.toContain(ex);
	});

	it("checks each item through the gate again, and acts on no one else's", async () => {
		const { ex } = await aboutTheirEx();
		const other = await asNewUser(2, user.root);
		const theirs = await taught(
			await moment("My ex called.", {}, other),
			"Their ex called them.",
			{ quote: undefined },
			other
		);
		const declined = await guess(
			await moment("I keep thinking about my ex."),
			"They still think about their ex."
		);
		await user.t.mutation(api.memory.remember.decline, { itemId: declined });

		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [ex, theirs, declined],
			text: "my ex",
		});

		const forgotten = await user.root.run(async (ctx) => ({
			declined: await ctx.db.get("memory_items", declined),
			theirs: await ctx.db.get("memory_items", theirs),
		}));
		expect(forgotten.theirs?.forgetId).toBeUndefined();
		expect(forgotten.declined?.forgetId).toBeUndefined();
		expect(
			(await other.t.query(api.memory.remember.list, {})).items
		).toHaveLength(1);
	});

	it("refuses a topic that names nothing", async () => {
		const { ex } = await aboutTheirEx();

		const refused = await user.t
			.mutation(api.memory.remember.forgetTopic, {
				itemIds: [ex],
				text: "forget everything I said",
			})
			.catch((e: unknown) => e);

		expect(codeOf(refused)).toBe(ERROR_CODES.memoryTopicRefused);
		expect((await screen()).items).toHaveLength(3);
		expect((await preview("forget everything I said")).items).toEqual([]);
	});

	it("refuses a topic of only small words, which would block nothing", async () => {
		const { ex } = await aboutTheirEx();

		const refused = await user.t
			.mutation(api.memory.remember.forgetTopic, {
				itemIds: [ex],
				text: "forget him",
			})
			.catch((e: unknown) => e);

		expect(codeOf(refused)).toBe(ERROR_CODES.memoryTopicRefused);
		expect(await doNotRecord()).toEqual([]);
	});

	it("keeps the topic blocked when an earlier forget of the same topic is undone", async () => {
		const { dog, ex } = await aboutTheirEx();
		const first = await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [ex],
			text: "my ex",
		});
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [dog],
			text: "my ex",
		});
		if (!first.forgetId) {
			throw new Error("nothing forgotten");
		}

		await user.t.mutation(api.memory.remember.undoForget, {
			forgetId: first.forgetId,
		});

		expect((await doNotRecord()).map((e) => e.text)).toContain("my ex");
	});

	it("hides each item at once, and takes their words out of the episode", async () => {
		const { dog, ex, session } = await aboutTheirEx();

		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [dog, ex],
			text: "my ex",
		});
		await rebuild([session]);

		expect((await heldByReaders()).map((i) => i.text)).toEqual([KOFI]);
		expect(episodeText(session)).not.toContain("Jamie");
		expect(episodeText(session)).not.toContain("dog");
		expect(episodeText(session)).toContain("The bus was late.");
	});

	it("keeps a fact told twice out of recall, though its item names only the first session", async () => {
		const first = await moment(`${EX_SAID}. The bus was late.`);
		const again = await moment(`${EX_SAID}. Work was slow today.`);
		const ex = await taught(first, EX, { quote: EX_SAID, sightings: 2 });

		await user.t.mutation(api.memory.remember.forget, { itemId: ex });
		await rebuild([first]);

		const matches = await recalled("Jamie texted me again");
		const said = matches.map((m) => m.text).join("\n");
		expect(matches.map((m) => m.key)).toContain(again);
		expect(said).not.toContain("Jamie");
		expect(said).toContain("Work was slow today.");
	});

	it("keeps forgotten words out of a recall made before the rebuild runs", async () => {
		const { dog, ex, session } = await aboutTheirEx();
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [dog, ex],
			text: "my ex",
		});

		// The stored episode still holds them: nothing has rebuilt it yet.
		expect(episodeText(session)).toContain("Jamie");
		const matches = await recalled("Jamie texted me again, the bus was late");
		const said = matches.map((m) => m.text).join("\n");
		expect(matches.map((m) => m.key)).toContain(session);
		expect(said).not.toContain("Jamie");
		expect(said).not.toContain("dog");
		expect(said).toContain("The bus was late.");
	});

	it("keeps their words out of recall when only another item finds the session", async () => {
		const { dog, ex, session } = await aboutTheirEx();
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [dog, ex],
			text: "my ex",
		});

		const [found] = await user.root.query(
			internal.memory.gate.screenCandidates,
			{
				keys: [session],
				profileId: user.profileId,
				replies: false,
				withWords: [session],
			}
		);

		expect(found?.text).toContain("The bus was late.");
		expect(found?.text).not.toContain("Jamie");
		expect(found?.text).not.toContain("dog");
		expect(found?.words).not.toContain("jamie");
	});

	it("can be undone as one within seven days, topic and all", async () => {
		const { dog, ex, session } = await aboutTheirEx();
		const { forgetId } = await user.t.mutation(
			api.memory.remember.forgetTopic,
			{ itemIds: [dog, ex], text: "my ex" }
		);
		if (!forgetId) {
			throw new Error("nothing forgotten");
		}
		vi.setSystemTime(NOW + 6 * DAY);

		expect(
			await user.t.mutation(api.memory.remember.undoForget, { forgetId })
		).toBe(true);
		await rebuild([session]);

		expect((await screen()).items).toHaveLength(3);
		expect(await doNotRecord()).toEqual([]);
		expect(episodeText(session)).toContain("Jamie");
	});

	it("purges each item after seven days, and never learns the topic again", async () => {
		const { dog, ex, session } = await aboutTheirEx();
		const { forgetId } = await user.t.mutation(
			api.memory.remember.forgetTopic,
			{ itemIds: [dog, ex], text: "forget what I said about my ex" }
		);
		if (!forgetId) {
			throw new Error("nothing forgotten");
		}
		vi.setSystemTime(NOW + 7 * DAY);
		await rebuild(
			await user.root.mutation(internal.memory.forget.purgeForgotten, {
				forgetId,
			})
		);

		const left = await user.root.run(async (ctx) => ({
			dog: await ctx.db.get("memory_items", dog),
			ex: await ctx.db.get("memory_items", ex),
		}));
		expect(left).toEqual({ dog: null, ex: null });
		expect((await doNotRecord()).map((e) => e.text)).toEqual(
			expect.arrayContaining(["my ex", EX_SAID])
		);
		expect(
			await user.t.mutation(api.memory.remember.undoForget, { forgetId })
		).toBe(false);

		// A later vent on the same topic, and the session read again.
		await relearnFrom(session, "Their ex Jamie keeps texting them.");
		const later = await moment("My ex sent a long message today.");
		await relearnFrom(
			later,
			"Their ex sent them a long message.",
			"My ex sent a long message today"
		);

		expect((await heldByReaders()).map((i) => i.text)).toEqual([KOFI]);
	});
});

describe("the do-not-record list", () => {
	it("shows what they asked Xolace never to learn, in their words", async () => {
		const { dog, ex } = await aboutTheirEx();
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [dog, ex],
			text: "Forget what I said about my ex.",
		});
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [],
			text: "my old job",
		});

		expect((await doNotRecord()).map((e) => e.text)).toEqual([
			"my old job",
			"my ex",
			EX_SAID,
			EX_DOG,
		]);
	});

	it("lets Xolace learn it again once they clear it", async () => {
		const { dog, ex, session } = await aboutTheirEx();
		const { forgetId } = await user.t.mutation(
			api.memory.remember.forgetTopic,
			{ itemIds: [dog, ex], text: "my ex" }
		);
		if (!forgetId) {
			throw new Error("nothing forgotten");
		}
		vi.setSystemTime(NOW + 7 * DAY);
		await user.root.mutation(internal.memory.forget.purgeForgotten, {
			forgetId,
		});

		for (const entry of await doNotRecord()) {
			await user.t.mutation(api.memory.remember.clearDoNotRecord, {
				entryId: entry.id,
			});
		}
		await rebuild([session]);
		const later = await moment("My ex sent a long message today.");
		await relearnFrom(
			later,
			"Their ex sent them a long message.",
			"My ex sent a long message today"
		);

		expect(await doNotRecord()).toEqual([]);
		expect((await heldByReaders()).map((i) => i.text)).toContain(
			"Their ex sent them a long message."
		);
		expect(episodeText(session)).toContain("Jamie");
	});

	it("is only theirs to see and clear", async () => {
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [],
			text: "my ex",
		});
		const [entry] = await doNotRecord();
		if (!entry) {
			throw new Error("no entry");
		}
		const other = await asNewUser(2, user.root);

		await other.t.mutation(api.memory.remember.clearDoNotRecord, {
			entryId: entry.id,
		});

		expect(await other.t.query(api.memory.remember.doNotRecord, {})).toEqual(
			[]
		);
		expect(await doNotRecord()).toHaveLength(1);
		await expect(
			asUnauthed().query(api.memory.remember.doNotRecord, {})
		).rejects.toThrow();
		await expect(
			asUnauthed().query(api.memory.remember.previewTopic, { text: "my ex" })
		).rejects.toThrow();
	});
});

describe("a do-not-record list longer than any one read", () => {
	/** Entries between the oldest and the newest: more than the old cap of 200 read. */
	async function manyForgotten(count: number) {
		await user.root.run(async (ctx) => {
			for (let n = 0; n < count; n++) {
				await ctx.db.insert("memory_do_not_record", {
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					text: `the tea they had on day ${n}`,
				});
			}
		});
	}

	it("still blocks by its oldest and its newest entry, in extraction, corrections and episodes", async () => {
		const { dog, ex, session } = await aboutTheirEx();
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [],
			text: "forget what I said about the bus",
		});
		await manyForgotten(250);
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [dog, ex],
			text: "my ex",
		});

		await rebuild([session]);
		const later = await moment("My ex sent a long message today.");
		await relearnFrom(
			later,
			"Their ex sent them a long message.",
			"My ex sent a long message today"
		);
		const corrections = await user.root.query(
			internal.memory.items.correctionInput,
			{ profileId: user.profileId, reader: "mirror" }
		);

		expect.soft(episodeText(session)).not.toContain("Jamie");
		expect.soft(episodeText(session)).not.toContain("bus");
		expect
			.soft((await heldByReaders()).map((i) => i.text))
			.not.toContain("Their ex sent them a long message.");
		expect
			.soft(corrections?.doNotRecord)
			.toEqual(expect.arrayContaining(["my ex", "the bus"]));
	});
});

describe("a topic forget goes with everything else", () => {
	/** A topic forgotten and still undoable, with one entry of its own. */
	async function forgottenTopic() {
		const { dog, ex } = await aboutTheirEx();
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [dog, ex],
			text: "my ex",
		});
		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [],
			text: "my old job",
		});
		expect(await doNotRecord()).toHaveLength(4);
	}

	const leftOf = () =>
		user.root.run(async (ctx) => ({
			doNotRecord: (await ctx.db.query("memory_do_not_record").collect())
				.length,
			forgets: (await ctx.db.query("memory_forgets").collect()).length,
			items: (await ctx.db.query("memory_items").collect()).length,
		}));

	it("the data wipe takes the do-not-record list and the forget", async () => {
		await forgottenTopic();

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await leftOf()).toEqual({ doNotRecord: 0, forgets: 0, items: 0 });
	});

	it("account deletion takes the do-not-record list and the forget", async () => {
		await forgottenTopic();
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);

		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});

		expect(await leftOf()).toEqual({ doNotRecord: 0, forgets: 0, items: 0 });
	});
});

/** Their do-not-record list as the screen shows it. */
const doNotRecord = () => user.t.query(api.memory.remember.doNotRecord, {});

/** The model proposes `text` from `session`, read (again) by extraction. */
async function relearnFrom(
	session: Id<"sessions">,
	text: string,
	quote = EX_SAID
) {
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
				quote,
				session: 1,
				text,
				type: "person",
			},
		],
	});
	await user.root.action(internal.memory.items.extractForUser, {
		profileId: user.profileId,
		sessionIds: [session],
	});
}

describe("forget reaches every session that mentions it", () => {
	const B_SAID = `Rang home tonight. ${KOFI_SAID}. Felt far away.`;

	/**
	 * Run what the forget queued: the scan for mentions and its rebuilds. The
	 * fake clock runs to every timer on the way; it goes back after, so the
	 * undo window is where it was.
	 */
	const settle = async () => {
		const now = Date.now();
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		vi.setSystemTime(now);
	};

	const forgetRow = (forgetId: Id<"memory_forgets">) =>
		user.root.run((ctx) => ctx.db.get("memory_forgets", forgetId));

	it("rebuilds a session that told it again, now and after the purge", async () => {
		const a = await moment(VENT);
		const id = await taught(a, KOFI);
		const b = await moment(B_SAID);
		expect(episodeText(b)).toContain("Kofi");

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});
		await settle();

		expect(episodeText(b)).not.toContain("Kofi");
		expect(episodeText(b)).toContain("Felt far away.");
		expect((await forgetRow(forgetId))?.sessionIds).toContain(b);
		// Re-indexed: the stored text its embedding and keyword score come
		// from holds none of it.
		expect(episodeText(b)).not.toContain("Accra");

		const rebuilt = await user.root.mutation(
			internal.memory.forget.purgeForgotten,
			{ forgetId }
		);
		expect(rebuilt).toContain(b);
		await rebuild(rebuilt);
		expect(episodeText(b)).not.toContain("Kofi");
	});

	it("puts the words back in that session on undo", async () => {
		const id = await taught(await moment(VENT), KOFI);
		const b = await moment(B_SAID);
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});
		await settle();
		expect(episodeText(b)).not.toContain("Kofi");

		expect((await forgetRow(forgetId))?.sessionIds).toContain(b);
		expect(
			await user.t.mutation(api.memory.remember.undoForget, { forgetId })
		).toBe(true);
		await settle();

		expect(episodeText(b)).toContain(KOFI_SAID);
	});

	it("rebuilds a session that names a forgotten topic but holds no item", async () => {
		const c = await moment("Jamie texted me again. I made soup.");

		await user.t.mutation(api.memory.remember.forgetTopic, {
			itemIds: [],
			text: "Jamie",
		});
		await settle();

		expect(episodeText(c)).not.toContain("Jamie");
		expect(episodeText(c)).toContain("I made soup.");
	});

	it("never touches a crisis session", async () => {
		const id = await taught(await moment(VENT), KOFI);
		const crisis = await moment(`${KOFI_SAID}. I can't do this.`, {
			safeguardLevel: "crisis",
		});
		const b = await moment(B_SAID);
		const before = episodeText(crisis);

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});
		await settle();

		const sessionIds = (await forgetRow(forgetId))?.sessionIds;
		expect(sessionIds).toContain(b);
		expect(sessionIds).not.toContain(crisis);
		expect(episodeText(crisis)).toBe(before);
	});

	it("reads a user's sessions a page at a time", async () => {
		const id = await taught(await moment(VENT), KOFI);
		for (let n = 0; n < 120; n++) {
			await seedSession(user.root, user.profileId, {
				rawInput: "A quiet day.",
				state: "completed",
			});
		}
		const b = await moment(B_SAID);
		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: id,
		});

		const first = await user.root.query(internal.memory.forget.mentionPage, {
			cursor: null,
			forgetId,
			profileId: user.profileId,
		});
		expect(first.isDone).toBe(false);
		expect(first.read).toBeLessThanOrEqual(50);
		expect(first.sessionIds).not.toContain(b);

		await settle();
		expect(episodeText(b)).not.toContain("Kofi");
	});
});
