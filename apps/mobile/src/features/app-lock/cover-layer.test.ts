import { describe, expect, it } from "vitest";
import { coverLayer } from "./cover-layer";

describe("coverLayer", () => {
	it("draws a lock on the window, launch cover or not", () => {
		expect(coverLayer("locked", true)).toBe("window");
		expect(coverLayer("locked", false)).toBe("window");
	});
});
