import { describe, expect, it } from "vitest";
import { PRIMARY_EMOTIONS } from "../../lib/understandingVocab";
import { TRY_THIS } from "./tryThis";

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
