/**
 * The in-memory RAG fake that convex-test runs memory through (#1077): it
 * searches the way `@convex-dev/rag` does, by meaning (vector) or by keyword
 * (full text), so recall tests exercise both lanes.
 */
import { embed } from "ai";
import { describe, expect, it } from "vitest";
import { type FakeRagEntry, ragFake } from "./mocks.helpers";

const NS = "profile_1";
const ctx = {};

function fakeWith(texts: Record<string, string>) {
	const store = new Map<string, FakeRagEntry>();
	const { rag } = ragFake(store);
	return {
		add: () =>
			Promise.all(
				Object.entries(texts).map(([key, text]) =>
					rag.add(ctx, { filterValues: [], key, namespace: NS, text })
				)
			),
		rag,
	};
}

const keys = (r: { entries: { key?: string }[] }) =>
	r.entries.map((e) => e.key);

describe("the RAG fake", () => {
	it("searches by meaning: nearest first, scored by cosine similarity", async () => {
		const { add, rag } = fakeWith({
			far: "The bus was late and the rain came down hard.",
			near: "Work was heavy today, the deadline at work again.",
		});
		await add();

		const found = await rag.search(ctx, {
			namespace: NS,
			query: "the deadline at work",
		});

		expect(keys(found)).toEqual(["near", "far"]);
		const [best, worst] = found.results.map((r) => r.score);
		expect(best).toBeGreaterThan(worst ?? 1);
		expect(best).toBeLessThanOrEqual(1);
	});

	it("searches by a precomputed vector from the same embedding model", async () => {
		const { add, rag } = fakeWith({
			far: "The bus was late and the rain came down hard.",
			near: "Work was heavy today, the deadline at work again.",
		});
		await add();
		const { embedding } = await embed({
			model: rag.options.textEmbeddingModel,
			value: "the deadline at work",
		});

		const found = await rag.search(ctx, { namespace: NS, query: embedding });

		expect(keys(found)).toEqual(["near", "far"]);
	});

	it("searches by keyword: only entries holding a word, the rarer word first", async () => {
		const { add, rag } = fakeWith({
			mum: "Work again. Mum rang at lunch and I let it ring out.",
			none: "Quiet evening, nothing much happened.",
			work1: "Work was long and the deadline moved.",
			work2: "Work again, the same deadline.",
		});
		await add();

		const found = await rag.search(ctx, {
			namespace: NS,
			query: "mum and work",
			searchType: "text",
		});

		expect(keys(found)[0]).toBe("mum");
		expect(keys(found)).not.toContain("none");
	});

	it("refuses a keyword search by vector, as the package does", async () => {
		const { rag } = fakeWith({});
		await expect(
			rag.search(ctx, { namespace: NS, query: [1, 0], searchType: "text" })
		).rejects.toThrow();
	});
});
