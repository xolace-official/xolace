// @vitest-environment edge-runtime
/**
 * The item lane of recall (#1078), through the memory gate: an episode is
 * found by the memory items it taught, scored by its best one (maxsim), and
 * carries it to the reader. Only an item they said or confirmed is voiced;
 * an inferred one only steers. Episodes are ingested for real; RAG is the
 * in-memory fake, whose "meaning" is shared words.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { buildMemoryContext } from "../ai/prompts/articulator";
import { recallLine } from "../talk/memory";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	ragFake,
} from "../test/mocks.helpers";
import type { EpisodicMatch } from "./episodes";
import { type MemoryReader, openMemory, recall } from "./gate";
import { itemKey } from "./items";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());

const AMA = "Their sister Ama is visiting next month.";
const ASK = "Ama is visiting next month";

let user: SeededUser;

// The fake clock's time, so the table below and the tests agree on what is past.
const NOW = Date.UTC(2026, 11, 10, 12);

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	store.clear();
	user = await asNewUser();
});

afterEach(() => {
	vi.useRealTimers();
});

/** A finished session; embedded as an episode unless `embedded` is false. */
async function moment(
	rawInput: string,
	{
		embedded = true,
		...session
	}: Partial<Doc<"sessions">> & {
		embedded?: boolean;
	} = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "That sounds like a lot.",
		rawInput,
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		riskFlag: session.safeguardLevel === "crisis",
	});
	if (embedded) {
		await user.root.action(internal.episodicMemory.ingestSession, {
			sessionId,
		});
	}
	return sessionId;
}

/** A memory item resting on `sessionId`, in the store and the item lane. */
async function taught(
	sessionId: Id<"sessions">,
	text: string,
	item: Partial<Doc<"memory_items">> = {}
): Promise<Id<"memory_items">> {
	const id = await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: Date.now(),
			latest: true,
			origin: "stated",
			// A stated item rests on their words, as extraction keeps it.
			quote: text,
			sessionId,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "fact",
			version: 1,
			...item,
		})
	);
	store.set(`${user.profileId}|${itemKey(id)}`, {
		filterValues: [{ name: "status", value: "item" }],
		key: itemKey(id),
		namespace: user.profileId,
		text,
	});
	return id;
}

const recalled = async (query: string, reader: MemoryReader = "mirror") => {
	const { access } = await user.root.run((ctx) =>
		openMemory(ctx, user.profileId, reader, Date.now())
	);
	return await user.root.action((ctx) => recall(ctx, access, { query }));
};

const matchOf = (matches: EpisodicMatch[], key: string) =>
	matches.find((m) => m.key === key);

describe("the item lane", () => {
	it("finds a moment by what it taught, first, carrying the item", async () => {
		const office = await moment(
			"Long week. The office was loud and I barely slept."
		);
		await moment("Rain all day, stayed in and read a book.");
		await taught(office, AMA);

		const { matches } = await recalled(ASK);

		expect(matches[0]?.key).toBe(office);
		expect(matches[0]?.item).toEqual({ text: AMA, told: true });
	});

	it("scores a moment by its best item", async () => {
		const office = await moment(
			"Long week. The office was loud and I barely slept."
		);
		await moment("Rain all day, stayed in and read a book.");
		const before = matchOf((await recalled(ASK)).matches, office)?.score ?? 0;

		await taught(office, "They like long walks after dinner.");
		await taught(office, AMA);
		const after = matchOf((await recalled(ASK)).matches, office);

		expect(after?.item?.text).toBe(AMA);
		expect(after?.score ?? 0).toBeGreaterThan(before);
	});

	it("finds a moment whose episode isn't kept yet, with its words", async () => {
		const office = await moment("The office was loud again.", {
			embedded: false,
		});
		await taught(office, AMA);

		const found = matchOf((await recalled(ASK)).matches, office);

		expect(found?.text).toContain("The office was loud again.");
		expect(found?.item?.text).toBe(AMA);
	});

	it("never returns an item as a moment", async () => {
		const office = await moment("Long week at the office.");
		await taught(office, AMA);

		const { matches } = await recalled(ASK, "memoryProfileWriter");

		expect(matches.map((m) => m.key)).toEqual([office]);
	});

	it.each([
		["declined", { status: "declined" as const }],
		["replaced by a newer version", { latest: false }],
		["expired", { expiresAt: NOW - 1 }],
	])("reads no item that is %s", async (_case, item) => {
		const office = await moment("Long week. The office was loud.");
		await taught(office, AMA, item);

		const found = matchOf((await recalled(ASK)).matches, office);

		expect(found?.item).toBeUndefined();
	});

	it("never lifts a crisis moment through its item", async () => {
		const crisis = await moment("I can't go on like this.", {
			safeguardLevel: "crisis",
		});
		await taught(crisis, AMA);

		const { matches } = await recalled(ASK);

		expect(matchOf(matches, crisis)).toBeUndefined();
	});
});

describe("inferred items steer, never speak", () => {
	it("an inferred item lifts its moment but is never voiced", async () => {
		const office = await moment(
			"Long week. The office was loud and I barely slept."
		);
		await taught(office, AMA, { origin: "inferred" });

		const { matches } = await recalled(ASK);
		const found = matchOf(matches, office);

		expect(found?.item).toEqual({ text: AMA, told: false });
		expect(buildMemoryContext(null, matches, false)).not.toContain(AMA);
		expect(
			recallLine(
				{
					createdAt: 0,
					entryType: "open_prompt",
					...found,
					text: found?.text ?? "",
				},
				Date.now()
			)
		).not.toContain(AMA);
	});

	it.each([
		["they said it", { origin: "stated" as const }],
		[
			"they confirmed it",
			{ origin: "inferred" as const, status: "confirmed" as const },
		],
	])("an item is voiced as theirs when %s", async (_case, item) => {
		const office = await moment(
			"Long week. The office was loud and I barely slept."
		);
		await taught(office, AMA, item);

		const { matches } = await recalled(ASK);
		const found = matchOf(matches, office);

		expect(buildMemoryContext(null, matches, false)).toContain(
			`They told you: ${AMA}`
		);
		expect(
			recallLine(
				{
					createdAt: 0,
					entryType: "open_prompt",
					...found,
					text: found?.text ?? "",
				},
				Date.now()
			)
		).toContain(`They told you: ${AMA}`);
	});
});
