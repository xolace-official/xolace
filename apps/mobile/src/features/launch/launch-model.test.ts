import { describe, expect, it } from "vitest";
import { coverMayLeave } from "./launch-model";

describe("coverMayLeave", () => {
	it("leaves anyway once it has been up for maxCoverMs", () => {
		expect(coverMayLeave(["gate", "bootstrap"], true)).toBe(true);
	});
});
