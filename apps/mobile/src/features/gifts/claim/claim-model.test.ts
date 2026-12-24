import { describe, expect, it } from "vitest";
import { claimView } from "./claim-model";
import { type ClaimStep, plusMonthStep } from "./claim-step";

const PLUS = { kind: "plus_month" } as const;

const view = (step: ClaimStep, reach = "reachable" as const) =>
	claimView(step, reach);

describe("claiming a month of Xolace+ (#1028)", () => {
	const starting: ClaimStep = { gift: PLUS, step: "starting" };

	it("is theirs once it has started, and offers to try again if it didn't", () => {
		expect(plusMonthStep(starting, "starting")).toEqual(starting);
		expect(plusMonthStep(starting, undefined)).toEqual(starting);
		expect(plusMonthStep(starting, "started")).toEqual({
			gift: PLUS,
			step: "claimed",
		});
		const stalled = plusMonthStep(starting, "not_started");
		expect(stalled).toEqual({ gift: PLUS, step: "stalled" });
		expect(view(stalled)).toMatchObject({
			primary: { action: "claim", label: "Try again" },
		});
		// Only a month being started moves on.
		const found: ClaimStep = { gift: PLUS, step: "found" };
		expect(plusMonthStep(found, "started")).toBe(found);
	});
});
