import { describe, expect, it } from "vitest";
import { joinDictation } from "@/lib/speech/dictation-transcript";

describe("joinDictation", () => {
	it("does not double the space iOS 18 prepends to post-pause segments", () => {
		expect(joinDictation("Sentence one.", " Sentence two.")).toBe(
			"Sentence one. Sentence two."
		);
	});
});
