import { describe, expect, it } from "vitest";
import { runReducer, startRun } from "./sit-run";

describe("the run", () => {
	it("ignores a stale beat's end", () => {
		const s = runReducer(startRun({ preRoll: false, total: 3 }), {
			serial: 0,
			total: 3,
			type: "advance",
		});
		expect(runReducer(s, { serial: 0, total: 3, type: "advance" })).toBe(s);
	});
});
