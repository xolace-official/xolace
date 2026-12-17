/**
 * Where a draft from nothing begins. Failure modes: some starting point is
 * never picked, or the pick falls off the list; two are the same; one names
 * an artist or a label, isn't a style generate takes, or names a voice an
 * instrumental won't have.
 */
import { describe, expect, it } from "vitest";
import { styleOk } from "../../pieces/sections";
import { DRAFT_STARTS, pickDraftStart } from "./starts";

const VOCAL_WORDS = /voice|vocal|choir|sing|hum/;

describe("the starting points", () => {
	it("picks every one across the random range, ends included", () => {
		const n = DRAFT_STARTS.length;
		expect(
			DRAFT_STARTS.map((_, i) => pickDraftStart(() => (i + 0.5) / n))
		).toEqual([...DRAFT_STARTS]);
		expect(pickDraftStart(() => 0)).toBe(DRAFT_STARTS[0]);
		expect(pickDraftStart(() => 0.999_999)).toBe(DRAFT_STARTS[n - 1]);
		expect(DRAFT_STARTS).toContain(pickDraftStart());
	});

	it("are distinct sounds a style could carry, with no proper names", () => {
		expect(new Set(DRAFT_STARTS).size).toBe(DRAFT_STARTS.length);
		for (const start of DRAFT_STARTS) {
			expect(styleOk(start)).toBe(true);
			// Lowercase throughout: no artist, song or label slips in by name.
			expect(start).toBe(start.toLowerCase());
		}
	});

	it("name no voice, so an instrumental's draft doesn't promise one", () => {
		for (const start of DRAFT_STARTS) {
			expect(start).not.toMatch(VOCAL_WORDS);
		}
	});
});
