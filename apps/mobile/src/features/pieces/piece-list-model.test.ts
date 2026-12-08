import { describe, expect, it } from "vitest";
import { listedSoFar } from "./piece-list-model";

describe("listedSoFar: Your pieces, a page at a time", () => {
	const cards = (n: number) => Array.from({ length: n }, (_, i) => i);

	it("has none only once it has run out", () => {
		expect(listedSoFar("Exhausted", [], 20).pieces).toEqual([]);
	});

	it("offers older pieces once it holds what was wanted", () => {
		expect(listedSoFar("CanLoadMore", cards(20), 20)).toMatchObject({
			canLoadMore: true,
			loadingMore: false,
			short: false,
		});
	});

	it("keeps asking when a page came back short of failed and refused cards", () => {
		expect(listedSoFar("CanLoadMore", cards(12), 20)).toMatchObject({
			canLoadMore: false,
			loadingMore: true,
			pieces: cards(12),
			short: true,
		});
	});

	it("is still loading, never 'none yet', while an empty page has more behind it", () => {
		for (const status of ["CanLoadMore", "LoadingMore"] as const) {
			expect(listedSoFar(status, [], 20)).toMatchObject({
				loadingMore: false,
				pieces: undefined,
			});
		}
	});
});
