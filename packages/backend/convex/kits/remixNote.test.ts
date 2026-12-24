// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	add,
	addByLink,
	decide,
	declareAge,
	edit,
	listed,
	made,
	NOW,
	remixed,
	setUp,
	submit,
} from "./review.helpers";

/** The note to a kit's maker that a kit made from it is on the shelf (#1239, #1254). */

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

const notes = (u: SeededUser) => u.t.query(api.kits.notices.list, {});
const remixNotes = async (u: SeededUser) =>
	(await notes(u)).filter(({ kind }) => kind === "remixed");

/** Sends it for review, and an admin approves it. */
async function putOnShelf(u: SeededUser, kitId: Id<"kits">) {
	await declareAge(u);
	expect(await submit(u, kitId)).toMatchObject({ ok: true });
	const reviewId = await u.root.run(
		async (ctx) => (await ctx.db.get("kits", kitId))?.pendingReviewId
	);
	await decide(u, reviewId as Id<"kit_reviews">);
}

describe("the note to the original's maker", () => {
	it("comes when a remix is on the shelf, not before, says nothing of who, and goes once seen", async () => {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await listed(maker);
		await add(other, kitId);
		await add(third, kitId);

		const remixId = await remixed(other, kitId);
		const byLink = await remixed(third, kitId);
		await addByLink(third, other, byLink);
		expect(await remixNotes(maker)).toEqual([]);

		await putOnShelf(other, remixId);
		const told = await remixNotes(maker);
		expect(told).toEqual([
			{ id: expect.any(String), kind: "remixed", kitId, kitName: "Exam night" },
		]);
		expect(await remixNotes(other)).toEqual([]);

		const noticeIds = told.map(({ id }) => id);
		await other.t.mutation(api.kits.notices.markSeen, { noticeIds });
		expect(await remixNotes(maker)).toHaveLength(1);
		await maker.t.mutation(api.kits.notices.markSeen, { noticeIds });
		expect(await remixNotes(maker)).toEqual([]);
	});

	it("comes once a remix, however often it goes back up", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const remixId = await remixed(other, kitId);
		await putOnShelf(other, remixId);

		await other.t.mutation(api.kits.share.stop, {
			kitId: remixId,
			offShelf: true,
		});
		await edit(other, remixId, "Cocoa");
		await putOnShelf(other, remixId);
		expect(await remixNotes(maker)).toHaveLength(1);
	});

	it("doesn't come for their own remix, from a kit off the shelf, or from someone they blocked", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await putOnShelf(maker, await remixed(maker, kitId));
		expect(await remixNotes(maker)).toEqual([]);

		const linkOnly = await made(maker);
		await addByLink(maker, other, linkOnly);
		await putOnShelf(other, await remixed(other, linkOnly));
		expect(await remixNotes(maker)).toEqual([]);

		const theirs = await listed(other);
		await maker.t.mutation(api.kits.blocks.block, { kitId: theirs });
		await add(other, kitId);
		await putOnShelf(other, await remixed(other, kitId));
		expect(await remixNotes(maker)).toEqual([]);
	});

	it("goes with the maker's data", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await putOnShelf(other, await remixed(other, kitId));
		expect(await remixNotes(maker)).toHaveLength(1);

		await maker.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: maker.profileId,
		});
		await maker.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(
			await maker.root.run((ctx) =>
				ctx.db
					.query("kit_notices")
					.filter((q) => q.eq(q.field("kitId"), kitId))
					.collect()
			)
		).toEqual([]);
	});
});
