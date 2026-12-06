import { describe, expect, it } from "vitest";
import { listedSoFar, nearEnd } from "./piece-list-model";

describe("listedSoFar: Your pieces, a page at a time", () => {
	const cards = (n: number) => Array.from({ length: n }, (_, i) => i);

	it("is loading until the first page arrives", () => {
		expect(listedSoFar("LoadingFirstPage", [], 20)).toEqual({
			canLoadMore: false,
			loadingMore: false,
			pieces: undefined,
			short: false,
		});
	});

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

	it("shows what it has while older pieces are on their way, and stops at the last", () => {
		expect(listedSoFar("LoadingMore", cards(20), 40)).toMatchObject({
			canLoadMore: false,
			loadingMore: true,
			pieces: cards(20),
		});
		expect(listedSoFar("Exhausted", cards(27), 40)).toMatchObject({
			canLoadMore: false,
			loadingMore: false,
			short: false,
		});
	});
});

describe("nearEnd: when Your pieces asks for older pieces", () => {
	it("not before the list is measured", () => {
		expect(nearEnd({ content: 0, offset: 0, viewport: 0 })).toBe(false);
	});

	it("not while there are screens of cards still below", () => {
		expect(nearEnd({ content: 3000, offset: 0, viewport: 800 })).toBe(false);
	});

	it("within half a screen of the end", () => {
		expect(nearEnd({ content: 3000, offset: 1800, viewport: 800 })).toBe(true);
		expect(nearEnd({ content: 3000, offset: 1799, viewport: 800 })).toBe(false);
	});

	it("when the cards don't fill the screen, so nothing can scroll", () => {
		expect(nearEnd({ content: 500, offset: 0, viewport: 800 })).toBe(true);
	});
});
