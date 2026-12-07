import { describe, expect, it } from "vitest";
import { outcomeOf } from "./report-outcome";

describe("outcomeOf", () => {
	it("folds a new report and counts it", () => {
		expect(outcomeOf({}).fold).toBe(true);
	});

	it("leaves the card when rate-limited: nothing was sent", () => {
		expect(outcomeOf({ rateLimited: true }).fold).toBe(false);
	});

	it("leaves the card when the call fails", () => {
		expect(outcomeOf("failed").fold).toBe(false);
	});
});
