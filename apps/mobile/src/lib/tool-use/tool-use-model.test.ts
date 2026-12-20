import { describe, expect, it } from "vitest";
import { finishes, TOOL_IN_USE_MS, type ToolInUse } from "./tool-use-model";

const OPENED: ToolInUse = {
	at: 1000,
	key: "reset",
	kind: "exercise",
	toolId: "tool_1",
};

describe("which finish marks the opened tool used", () => {
	it("is the same kind and key, within the window", () => {
		expect(finishes(OPENED, { key: "reset", kind: "exercise" }, 2000)).toBe(
			true
		);
		expect(finishes(OPENED, { kind: "exercise" }, 1000 + TOOL_IN_USE_MS)).toBe(
			true
		);
	});

	it("is never another kind, another key, too late, or nothing opened", () => {
		expect(finishes(OPENED, { key: "reset", kind: "track" }, 2000)).toBe(false);
		expect(finishes(OPENED, { key: "other", kind: "exercise" }, 2000)).toBe(
			false
		);
		expect(finishes(OPENED, { kind: "exercise" }, 1001 + TOOL_IN_USE_MS)).toBe(
			false
		);
		expect(finishes(null, { kind: "exercise" }, 2000)).toBe(false);
	});

	it("matches a keyless opening (a vent) by kind alone", () => {
		const vent: ToolInUse = { at: 0, kind: "vent", toolId: "tool_2" };
		expect(finishes(vent, { kind: "vent" }, 10)).toBe(true);
	});
});
