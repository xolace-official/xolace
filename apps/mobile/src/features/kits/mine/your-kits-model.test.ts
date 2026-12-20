import { describe, expect, it } from "vitest";
import { YOUR_INSTALLED } from "../dev/fixtures";
import { yourKitsState } from "./your-kits-model";

describe("Your kits", () => {
	it("is loading until the read answers, closed while kits are off", () => {
		expect(yourKitsState(undefined)).toEqual({ phase: "loading" });
		expect(yourKitsState(null)).toEqual({ phase: "closed" });
	});

	it("lists what the server sends, in its order", () => {
		expect(yourKitsState({ installed: YOUR_INSTALLED })).toEqual({
			installed: YOUR_INSTALLED,
			phase: "ready",
		});
	});
});
