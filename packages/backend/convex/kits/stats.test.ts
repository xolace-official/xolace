// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { AnchorAnswer } from "../followUps/anchors";
import {
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { made as getMade } from "./mine";
import { get as getPage } from "./page";
import {
	addByLink,
	add as addKit,
	admin,
	decide,
	declareAge,
	listed,
	made,
	NOW,
	pageOf,
	remixed,
	removeCopy,
	setUp,
	submit,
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

describe("who counts", () => {
	it("everyone who ever added it, but its maker, and removing it takes nobody off", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		expect(await split(maker, kitId)).toEqual(NOBODY);

		await add(other, kitId);
		await add(other, kitId);
		await add(await asNewUser(3, maker.root), kitId);
		await removeCopy(maker, kitId);
		await add(maker, kitId);
		expect(await split(maker, kitId)).toEqual({ ...NOBODY, added: 2 });

		await removeCopy(other, kitId);
		expect(await split(maker, kitId)).toEqual({ ...NOBODY, added: 2 });
	});

	it("each person once, however often they answer and about however many of its items", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const added = { ...NOBODY, added: 1 };

		await answer(other, kitId, "didnt_get_to_it");
		expect(await split(maker, kitId)).toEqual(added);

		await answer(other, kitId, "not_this_time");
		const answered = { ...added, answered: 1, notHelped: 1 };
		expect(await split(maker, kitId)).toEqual(answered);

		await answer(other, kitId, "helped", 1);
		await answer(other, kitId, "a_little", 2);
		await answer(other, kitId, "not_this_time", 2);
		expect(await split(maker, kitId)).toEqual({ ...answered, helped: 1 });

		await answer(maker, kitId, "helped");
		expect(await split(maker, kitId)).toEqual({ ...answered, helped: 1 });
	});

	it("someone who felt worse after, and each item it was, for the team alone", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		await add(other, kitId);
		await add(third, kitId);

		await answer(other, kitId, "heavier");
		await answer(other, kitId, "heavier");
		await answer(other, kitId, "heavier", 1);
		await answer(third, kitId, "heavier", 1);

		const kit = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(kit?.stats).toMatchObject({
			added: 2,
			answered: 2,
			heavier: 2,
			heavierItems: [
				{ item: "Call a friend", people: 2 },
				{ item: "Walk", people: 1 },
			],
			notHelped: 0,
		});
	});

	it("someone who made their own from it once, a team kit's too, and never its maker", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await remixed(other, kitId);
		await remixed(other, kitId);
		await removeCopy(other, kitId);
		await add(other, kitId);
		await remixed(other, kitId);
		await remixed(maker, kitId);
		expect(await split(maker, kitId)).toEqual({
			...NOBODY,
			added: 2,
			remixed: 1,
		});

		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, {
				makerType: "team",
				makerUserId: undefined,
			})
		);
		const third = await asNewUser(3, maker.root);
		await add(third, kitId);
		await remixed(third, kitId);
		expect((await split(maker, kitId)).remixed).toBe(2);
	});

	it("someone who deleted the first one they made from it and made another, once", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const first = await remixed(other, kitId);
		await removeCopy(other, first);
		expect(await maker.root.run((ctx) => ctx.db.get("kits", first))).toBeNull();
		await remixed(other, kitId);
		expect(await split(maker, kitId)).toEqual({
			...NOBODY,
			added: 1,
			remixed: 1,
		});
	});
});

describe("an answer", () => {
	it("saves without touching the numbers, which count it after, once however often that runs", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const rows = () =>
			maker.root.run(async (ctx) => ({
				copies: await ctx.db.query("kit_installs").collect(),
				stats: await ctx.db.query("kit_stats").collect(),
			}));
		const before = await rows();
		const cardId = await resolve(other, kitId, "heavier");
		expect(await rows()).toEqual(before);

		await runNow(other);
		const counted = {
			...NOBODY,
			added: 1,
			answered: 1,
			heavier: 1,
		};
		expect(await split(maker, kitId)).toEqual(counted);
		await other.root.mutation(internal.kits.stats.countAnswer, { cardId });
		expect(await split(maker, kitId)).toEqual(counted);
	});

	it("counts nothing once its card or their copy is gone", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const cardId = await resolve(other, kitId, "helped");
		await other.root.run((ctx) => ctx.db.delete("follow_up_cards", cardId));
		await runNow(other);
		await resolve(other, kitId, "helped");
		await removeCopy(other, kitId);
		await runNow(other);
		expect(await split(maker, kitId)).toEqual({ ...NOBODY, added: 1 });
	});
});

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
	it("is Monday's numbers, and nothing said since until the next", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		for (let n = 3; n < 6; n += 1) {
			await add(await asNewUser(n, maker.root), kitId);
		}
		await snapshot(maker, MONDAY);
		expect(await going(maker, kitId)).toEqual({ remixes: [] });
		expect(await notes(maker)).toEqual([]);

		await add(await asNewUser(6, maker.root), kitId);
		// A second run in the week would say when it moved.
		await snapshot(maker, MONDAY + DAY);
		expect(await going(maker, kitId)).toEqual({ remixes: [] });

		await snapshot(maker, MONDAY + 7 * DAY);
		expect(await going(maker, kitId)).toEqual({ addedBand: 5, remixes: [] });
		expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
			{ numbers: { addedBand: 5 } },
		]);
	});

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

	it("reads the same with nobody and with a few", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const seen = async () => ({
			made: await maker.t.query(api.kits.mine.made, {}),
			page: await going(maker, kitId),
		});
		await snapshot(maker, MONDAY);
		const nobody = await seen();
		expect(nobody.made).toMatchObject([{ numbers: {} }]);

		await add(other, kitId);
		expect(await seen()).toEqual(nobody);
		await snapshot(maker, MONDAY + 7 * DAY);
		expect(await seen()).toEqual(nobody);
		// Nor a row that would say so by coming.
		expect(
			await maker.root.run((ctx) =>
				ctx.db.query("kit_stats_snapshots").collect()
			)
		).toEqual([]);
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

	it("starts once someone else could have it", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		expect(await going(maker, kitId)).toBeUndefined();
		await addByLink(maker, other, kitId);
		expect(await going(maker, kitId)).toEqual({ remixes: [] });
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

	it("reaches every kit, past the first batch", async () => {
		const { maker, other } = await setUp();
		const others = await made(maker);
		await maker.root.run(async (ctx) => {
			for (let n = 0; n < 100; n += 1) {
				await ctx.db.insert("kit_stats", {
					...NOBODY,
					heavierItems: [],
					kitId: others,
				});
			}
		});
		const kitId = await listed(maker);
		await add(other, kitId);
		await counts(maker, kitId, { added: 12 });
		await snapshot(maker, MONDAY);
		await maker.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await going(maker, kitId)).toEqual({ addedBand: 10, remixes: [] });
	});

	it("names the kits made from it only on the shelf, while they credit it, and none from someone they blocked", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		await declareAge(other);
		await add(other, kitId);
		await add(third, kitId);
		await remixed(third, kitId);
		const own = await remixed(maker, kitId);
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", own, { listedAt: NOW, shelf: "listed" })
		);
		const remixId = await remixed(other, kitId);
		await submit(other, remixId);
		const reviewId = await maker.root.run(
			async (ctx) => (await ctx.db.get("kits", remixId))?.pendingReviewId
		);
		await decide(other, reviewId as Id<"kit_reviews">);
		const named = { remixes: [{ id: remixId, name: "Exam night" }] };
		expect(await going(maker, kitId)).toEqual(named);

		await maker.t.mutation(api.kits.blocks.block, { kitId: remixId });
		expect(await going(maker, kitId)).toEqual({ remixes: [] });
		await maker.t.mutation(api.kits.blocks.unblock, { kitId: remixId });
		expect(await going(maker, kitId)).toEqual(named);

		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { linkedAt: NOW, shelf: "none" })
		);
		expect(await going(maker, kitId)).toEqual({ remixes: [] });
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

	it("an item's takedown drops that item's alone, for good", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await answer(other, kitId, "heavier");
		await answer(other, kitId, "heavier", 1);
		const third = await asNewUser(3, maker.root);
		await add(third, kitId);
		const [first] = (await copyOf(other, kitId)).items;
		const before = await split(maker, kitId);

		await admin(maker).mutation(api.admin.kitTakedowns.takeDown, {
			...WHY,
			itemKey: first?.itemKey,
			kitId,
		});
		// The takedown's batches haven't reached their copy yet.
		await answer(third, kitId, "heavier");
		expect(await split(maker, kitId)).toEqual(before);
		const kit = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(kit?.stats.heavierItems).toMatchObject([
			{ item: "Call a friend", people: 1 },
		]);
	});

	it.each(["withdrawn", "delisted"])(
		"not a kit %s: whoever has it still counts",
		async (how) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker);
			await add(other, kitId);
			if (how === "withdrawn") {
				await maker.t.mutation(api.kits.share.stop, { kitId });
			} else {
				await admin(maker).mutation(api.admin.kitReports.delist, {
					kitId,
					reason: "health_claim",
				});
			}
			await answer(other, kitId, "helped");
			await counts(maker, kitId, { added: 12 });
			await snapshot(maker, MONDAY);
			expect(await split(maker, kitId)).toMatchObject({
				answered: 1,
				helped: 1,
			});
			expect(await going(maker, kitId)).toEqual({ addedBand: 10, remixes: [] });
		}
	);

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
