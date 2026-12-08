import { describe, expect, it } from "vitest";
import { afterDraft, composedOf, NO_PROVENANCE } from "./composed-model";
import { NO_WORDS, type Words } from "./words-model";

const typed = (over: Partial<Words>): Words => ({ ...NO_WORDS, ...over });

describe("composedOf: what piece_started may say of the words (#1011)", () => {
	it("never carries words: only booleans", () => {
		const p = afterDraft(NO_PROVENANCE, "description", "secret words");
		for (const value of Object.values(
			composedOf(p, typed({ description: "other words" }))
		)) {
			expect(typeof value).toBe("boolean");
		}
	});
});
