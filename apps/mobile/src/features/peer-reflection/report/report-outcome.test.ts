import { describe, expect, it } from "vitest";
import { COPY } from "../copy";
import { outcomeOf } from "./report-outcome";

describe("outcomeOf", () => {
	it("folds a new report and counts it", () => {
		expect(outcomeOf({})).toEqual({
			fold: true,
			toast: COPY.toast.reported,
			track: true,
		});
	});

	it("folds one already reported, without counting it again", () => {
		expect(outcomeOf({ alreadyReported: true })).toEqual({
			fold: true,
			toast: COPY.toast.alreadyReported,
			track: false,
		});
	});

	it("leaves the card when rate-limited: nothing was sent", () => {
		expect(outcomeOf({ rateLimited: true })).toEqual({
			fold: false,
			toast: COPY.toast.reportLimited,
			track: false,
		});
	});

	it("leaves the card when the call fails", () => {
		expect(outcomeOf("failed")).toEqual({
			fold: false,
			toast: COPY.toast.failed,
			track: false,
		});
	});
});
