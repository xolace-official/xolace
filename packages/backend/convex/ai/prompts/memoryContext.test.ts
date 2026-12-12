import { describe, expect, it } from "vitest";
import { buildMemoryContext } from "./articulator";

describe("buildMemoryContext (#1077)", () => {
	it("marks a moment recall flagged weak as a faint link, and leaves a strong one as it was", () => {
		const block = buildMemoryContext(null, [
			{ text: "Tobi cancelled on me again", weak: false },
			{ text: "A long day at work", weak: true },
		]);

		expect(block).toContain("-- moment 1 -- \nTobi cancelled on me again");
		expect(block).toContain(
			"-- moment 2 (a faint link: it may not connect) -- \nA long day at work"
		);
	});

	it("still takes moments as plain text, as an older caller passes them", () => {
		expect(buildMemoryContext(null, ["Tobi cancelled on me again"])).toContain(
			"-- moment 1 -- \nTobi cancelled on me again"
		);
	});
});
