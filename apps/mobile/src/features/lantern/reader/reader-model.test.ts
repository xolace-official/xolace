import { describe, expect, it } from "vitest";
import {
	leaveShare,
	MOVED,
	pickUpAt,
	prepareBody,
	resumeOnOpen,
} from "@/features/lantern/reader/reader-model";

describe("where a read opens (§5.3)", () => {
	it("opens at the stored place and offers no pill", () => {
		expect(resumeOnOpen("place", 0.4)).toBe(0.4);
		expect(pickUpAt("place", 0.4)).toBeNull();
	});

	it("has nothing to resume with no place, at 0, or past the ceiling", () => {
		for (const p of [null, undefined, 0, 0.98, 1]) {
			expect(resumeOnOpen("place", p)).toBeNull();
			expect(pickUpAt("top", p)).toBeNull();
		}
	});
});

describe("the place kept on leaving", () => {
	it("keeps nothing until the reader has moved, or before layout", () => {
		expect(leaveShare(MOVED - 1, 1000)).toBeNull();
		expect(leaveShare(500, 0)).toBeNull();
	});
});

describe("copy", () => {
	it("drops the leading title and leads a callout with its kind", () => {
		expect(prepareBody("# Title\n\nBody")).toBe("Body");
		expect(prepareBody("> [!TIP]\n> Try this")).toBe("> **Tip**\\\n> Try this");
	});
});
