import { describe, expect, it } from "vitest";
import { coverLayer } from "./cover-layer";

describe("coverLayer", () => {
	it("draws the cold start's setting read in the tree, under the launch cover", () => {
		expect(coverLayer("loading", true)).toBe("in-tree");
	});

	it("draws a read with the launch cover gone (an account change, a sign-out) on the window", () => {
		expect(coverLayer("loading", false)).toBe("window");
	});

	it("draws a lock on the window, launch cover or not", () => {
		expect(coverLayer("locked", true)).toBe("window");
		expect(coverLayer("locked", false)).toBe("window");
	});

	it("draws nothing when off or unlocked", () => {
		for (const launchCoverUp of [true, false]) {
			expect(coverLayer("off", launchCoverUp)).toBe("none");
			expect(coverLayer("unlocked", launchCoverUp)).toBe("none");
		}
	});
});
