import { describe, expect, it } from "vitest";
import { PRIMARY_EMOTIONS } from "../../lib/understandingVocab";
import { withhold } from "./history";
import { TRY_THIS } from "./tryThis";

/**
 * Safety wording (#567): a try-this card may never point at medication, diet,
 * crisis help, cost or quitting, and an emotion outside the Understanding's
 * words would silently never match.
 */
const FORBIDDEN =
	/\b(medication|medicine|pills?|doctor|gp|therap(y|ist)|diagnos\w*|crisis|helpline|hotline|emergency|call|phone (him|her|them)|text (him|her|them)|alcohol|drink|caffeine|coffee|diet|eat|meal|buy|pay|subscribe|quit)\b/i;

describe("try-this catalog safety wording (#567)", () => {
	it("keeps every entry off forbidden wording and inside the emotion words", () => {
		for (const t of TRY_THIS) {
			expect(t.title).not.toMatch(FORBIDDEN);
			expect(t.detail).not.toMatch(FORBIDDEN);
			expect(t.humanContact).toBe(false);
			for (const e of t.emotions) {
				expect(PRIMARY_EMOTIONS).toContain(e);
			}
		}
	});
});

describe("withhold counts try-this as one slot (#567)", () => {
	const types = (...actionTypes: string[]) =>
		actionTypes.map((actionType) => ({ actionType }));
	const catalog = types("breathing", "bridge", "xolacer", "try_a", "try_b");

	it("keeps a skipped type when two try-this entries would only pad the count to MAX_TWIGS", () => {
		expect(withhold(catalog, ["bridge"]).withheld).toEqual([]);
	});

	it("withholds a skipped try-this while a sibling still fills the slot", () => {
		expect(withhold(catalog, ["try_a"]).withheld).toEqual(["try_a"]);
	});
});
