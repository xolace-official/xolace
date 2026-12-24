// @vitest-environment edge-runtime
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
});
