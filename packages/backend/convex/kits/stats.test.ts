// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { AnchorAnswer } from "../followUps/anchors";
import { makeIdentity, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { made as getMade } from "./mine";
import { get as getPage } from "./page";
import {
	add as addKit,
	admin,
	listed,
	NOW,
	pageOf,
	setUp,
} from "./review.helpers";

/** A kit's numbers (#1254): who counts, and what its maker and the team read. */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () =>
				Promise.resolve({
					content: [{ text: '{"flagged": []}', type: "text" }],
					id: crypto.randomUUID(),
					usage: { input_tokens: 500, output_tokens: 20 },
				}),
		},
	}),
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: () => Promise.resolve({ kind: "pass" }),
}));

beforeEach(() => {
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const NOBODY = {
	added: 0,
	answered: 0,
	heavier: 0,
	helped: 0,
	notHelped: 0,
	remixed: 0,
};

/** The raw split, as the team reads it. */
async function split(u: SeededUser, kitId: Id<"kits">) {
	const kit = await admin(u).query(api.admin.kits.get, { kitId });
	if (!kit) {
		throw new Error("no kit");
	}
	const { heavierItems: _items, shown: _shown, ...people } = kit.stats;
	return people;
}

const copyOf = async (u: SeededUser, kitId: Id<"kits">) => {
	const copy = await u.root.run((ctx) =>
		ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_kitId", (q) =>
				q.eq("emotionalProfileId", u.profileId).eq("kitId", kitId)
			)
			.unique()
	);
	if (!copy) {
		throw new Error("no copy");
	}
	return copy;
};

/** What was set going at once has run, and nothing set for later. */
async function runNow(u: SeededUser) {
	vi.advanceTimersByTime(1);
	await u.root.finishInProgressScheduledFunctions();
}

/** Adds the kit, and the count the add set going has run. */
async function add(...kit: Parameters<typeof addKit>) {
	const added = await addKit(...kit);
	await runNow(kit[0]);
	return added;
}

/** Answers a check-in that asked about this item of their copy, and counts it. */
async function answer(...said: Parameters<typeof resolve>) {
	const cardId = await resolve(...said);
	await runNow(said[0]);
	return cardId;
}

async function resolve(
	u: SeededUser,
	kitId: Id<"kits">,
	anchorAnswer: AnchorAnswer,
	item = 0
) {
	const { items } = await copyOf(u, kitId);
	const cardId = await u.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			anchorItemId: items[item]?.toolId,
			anchorKind: "tool",
			anchorQuestion: "Did it help?",
			cardText: "How is it sitting with you?",
			createdAt: Date.now(),
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			status: "ready",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
		})
	);
	expect(
		await u.t.mutation(api.followUps.resolveCard, {
			anchorAnswer,
			cardId,
			response: "still_here",
		})
	).toBe("accepted");
	return cardId;
}

const DAY = 24 * 60 * 60 * 1000;
/** The Monday after `NOW`, a Sunday, when the cron runs. */
const MONDAY = Date.UTC(2026, 11, 21, 4);

const snapshot = async (u: SeededUser, at: number) => {
	vi.setSystemTime(at);
	await u.root.mutation(internal.kits.statsSnapshot.take, {});
};
const counts = (
	u: SeededUser,
	kitId: Id<"kits">,
	people: Partial<typeof NOBODY>
) =>
	u.root.run(async (ctx) => {
		const stats = await ctx.db
			.query("kit_stats")
			.withIndex("by_kitId", (q) => q.eq("kitId", kitId))
			.unique();
		if (!stats) {
			throw new Error("no numbers");
		}
		await ctx.db.patch("kit_stats", stats._id, people);
	});
const going = async (u: SeededUser, kitId: Id<"kits">) => {
	const page = await pageOf(u, { kitId });
	return page.kind === "closed" ? undefined : page.howItsGoing;
};
const notes = async (u: SeededUser) =>
	(await u.t.query(api.kits.notices.list, {})).filter(
		({ kind }) => kind === "first_numbers"
	);

describe("what its maker sees", () => {
	it.each([
		[{ added: 9, answered: 9, helped: 9 }, { addedBand: 5 }],
		[
			{ added: 19, answered: 10, helped: 7 },
			{ addedBand: 10, helpedTenths: 7 },
		],
		[{ added: 49, answered: 40, helped: 1 }, { addedBand: 20 }],
		[
			{ added: 54, answered: 40, helped: 40, remixed: 4 },
			{ addedBand: 50, helpedTenths: 10 },
		],
		[
			{ added: 55, remixed: 5 },
			{ addedBand: 60, remixedBand: 5 },
		],
		[
			{ added: 1234, remixed: 12 },
			{ addedBand: 1230, remixedBand: 10 },
		],
	])("rounds %j to %j", async (people, seen) => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await counts(maker, kitId, people);
		await snapshot(maker, MONDAY);
		expect(await going(maker, kitId)).toEqual({ ...seen, remixes: [] });
	});

	it("is never read from the counts, which would say when each person came", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await counts(maker, kitId, { added: 30 });
		await snapshot(maker, MONDAY);

		const readBy = async (
			read: typeof getPage | typeof getMade,
			args: Record<string, unknown>
		) => {
			const tables = new Set<string>();
			await maker.root.run(async (ctx) => {
				const db = new Proxy(ctx.db, {
					get: (target, key) => {
						const held = Reflect.get(target, key);
						return typeof held === "function"
							? (table: string, ...rest: unknown[]) => {
									tables.add(table);
									return held.call(target, table, ...rest);
								}
							: held;
					},
				});
				const auth = {
					getUserIdentity: () =>
						Promise.resolve({
							...makeIdentity(1),
							tokenIdentifier: `${makeIdentity(1).issuer}|${makeIdentity(1).subject}`,
						}),
				};
				const { _handler } = read as unknown as {
					_handler: (ctx: unknown, args: unknown) => Promise<unknown>;
				};
				expect(
					JSON.stringify(await _handler({ ...ctx, auth, db }, args))
				).toContain('"addedBand":20');
			});
			return tables;
		};
		for (const tables of [
			await readBy(getPage, { kitId }),
			await readBy(getMade, {}),
		]) {
			expect(tables).toContain("kits");
			expect(tables).not.toContain("kit_stats");
		}
	});

	it("is theirs alone, and the raw split the team's", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await counts(maker, kitId, { added: 30, answered: 20, helped: 10 });
		await snapshot(maker, MONDAY);

		expect(await going(maker, kitId)).toBeDefined();
		expect(await going(other, kitId)).toBeUndefined();
		expect(await other.t.query(api.kits.mine.made, {})).toEqual([]);
		for (const u of [maker, other]) {
			await expect(u.t.query(api.admin.kits.get, { kitId })).rejects.toThrow();
		}
	});

	it("comes with one note, the first time there's a number, never pushed", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await maker.root.finishInProgressScheduledFunctions();
		await counts(maker, kitId, { added: 5 });
		const pushes = () =>
			maker.root.run(async (ctx) =>
				(await ctx.db.system.query("_scheduled_functions").collect()).filter(
					({ name }) => name.includes("kits/push")
				)
			);
		const before = (await pushes()).length;

		await snapshot(maker, MONDAY);
		await counts(maker, kitId, { added: 50, answered: 10, helped: 9 });
		await snapshot(maker, MONDAY + 7 * DAY);
		expect(await notes(maker)).toMatchObject([
			{ kitId, kitName: "Exam night" },
		]);
		expect(await pushes()).toHaveLength(before);
	});

	it("sends no note to a maker whose data is being erased", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await counts(maker, kitId, { added: 5 });
		await maker.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", maker.profileId, {
				dataWipeInProgress: true,
			})
		);
		await snapshot(maker, MONDAY);
		expect(
			await maker.root.run((ctx) =>
				ctx.db
					.query("kit_notices")
					.filter((q) => q.eq(q.field("kind"), "first_numbers"))
					.collect()
			)
		).toEqual([]);
	});
});

const WHY = { note: "It explains a method", reason: "self_harm" } as const;
const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

describe("what ends the counting", () => {
	it("a takedown deletes the numbers, and an answer after it brings none back", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await answer(other, kitId, "helped");
		await counts(maker, kitId, { added: 30 });
		await snapshot(maker, MONDAY);

		await admin(maker).mutation(api.admin.kitTakedowns.takeDown, {
			...WHY,
			kitId,
		});
		await answer(other, kitId, "heavier");
		expect(await split(maker, kitId)).toEqual(NOBODY);
		expect(await going(maker, kitId)).toBeUndefined();
		const [row] = (await maker.t.query(api.kits.mine.made, {})) ?? [];
		expect(row).not.toHaveProperty("numbers");
		await settle(maker);
		expect(await split(maker, kitId)).toEqual(NOBODY);
		const left = await maker.root.run((ctx) =>
			ctx.db.query("kit_notices").collect()
		);
		expect(left.map(({ kind }) => kind)).not.toContain("first_numbers");
		expect(
			await maker.root.run((ctx) =>
				ctx.db.query("kit_stats_snapshots").collect()
			)
		).toEqual([]);
	});

	it("not someone's data wipe, which leaves no link to them", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await answer(other, kitId, "heavier");
		const before = await split(maker, kitId);
		await other.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: other.profileId,
		});
		await settle(other);
		expect(
			await other.root.run((ctx) =>
				ctx.db
					.query("kit_installs")
					.withIndex("by_emotionalProfileId_and_kitId", (q) =>
						q.eq("emotionalProfileId", other.profileId).eq("kitId", kitId)
					)
					.collect()
			)
		).toEqual([]);
		expect(await split(maker, kitId)).toEqual(before);
	});

	it("not someone's account going, nor the maker's, who leaves no link to it", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await answer(other, kitId, "heavier");
		const before = await split(maker, kitId);
		for (const u of [other, maker]) {
			await u.root.run((ctx) =>
				ctx.db.patch("users", u.userId, { accountStatus: "purging" })
			);
			await u.root.mutation(internal.jobs.accountDeletion.purgeUser, {
				userId: u.userId,
			});
			await settle(u);
			expect(await split(maker, kitId)).toEqual(before);
		}
		await counts(maker, kitId, { added: 30 });
		await snapshot(maker, MONDAY);
		const left = await maker.root.run(async (ctx) => ({
			notices: await ctx.db.query("kit_notices").collect(),
			stats: JSON.stringify([
				await ctx.db.query("kit_stats").collect(),
				await ctx.db.query("kit_stats_snapshots").collect(),
			]),
		}));
		expect(left.notices).toEqual([]);
		expect(left.stats).not.toContain(other.profileId);
	});
});
