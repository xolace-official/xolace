import { describe, expect, it } from "vitest";
import { COPY } from "../copy";
import { outcomeOf } from "./report-outcome";

describe("outcomeOf", () => {
	it("leaves the card when the call fails", () => {
		expect(outcomeOf("failed")).toEqual({
			fold: false,
			toast: COPY.toast.failed,
			track: false,
		});
	});
});
