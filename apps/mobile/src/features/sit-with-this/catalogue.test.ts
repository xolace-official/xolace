import { describe, expect, it } from "vitest";
import { resolveContent } from "./catalogue";

describe("resolveContent", () => {
	it("uses the default when any slot is missing", () => {
		const step = {
			content: "{{a}} {{b}}",
			defaultContent: "fallback",
			order: 1,
			slotKeys: ["a", "b"],
			type: "text" as const,
		};
		expect(resolveContent(step, { a: "x" })).toBe("fallback");
		expect(resolveContent(step, { a: "x", b: "y" })).toBe("x y");
	});
});
