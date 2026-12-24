import { describe, expect, it } from "vitest";
import { type ClaimStrengthSignal, routeClaimStrength } from "./routing";

const reachable: ClaimStrengthSignal = {
	atCap: false,
	confidence: 0.72,
	entryType: "open_prompt",
	gapNamedThisSession: false,
	isEscalation: false,
	profileReachedToday: false,
	specificity: 2,
};

const route = (over: Partial<ClaimStrengthSignal> = {}) =>
	routeClaimStrength({ ...reachable, ...over });

describe("routeClaimStrength — suppression", () => {
	it("never reaches on an escalated session", () => {
		expect(route({ isEscalation: true })).toBe("measured");
	});
});
