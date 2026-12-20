import { describe, expect, it } from "vitest";
import {
	type ClaimStrengthSignal,
	EPISODIC_CONNECT_FLOOR,
	routeClaimStrength,
} from "./routing";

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

describe("routeClaimStrength — the gate", () => {
	it("reaches on a faint, memory-less, eligible session", () => {
		expect(route()).toBe("reaching");
	});

	it("does not reach when memory connected", () => {
		expect(route({ episodicTopScore: EPISODIC_CONNECT_FLOOR })).toBe(
			"measured"
		);
		expect(route({ episodicTopScore: EPISODIC_CONNECT_FLOOR - 0.01 })).toBe(
			"reaching"
		);
	});

	it("reads whether memory connected from the calibrated score when there is one (#1077)", () => {
		expect(route({ episodicScore: 0.9, episodicTopScore: 0.1 })).toBe(
			"measured"
		);
		expect(route({ episodicScore: 0.1, episodicTopScore: 0.9 })).toBe(
			"reaching"
		);
	});
});

describe("routeClaimStrength — suppression", () => {
	it("never reaches on body_scan, the one remaining low-bandwidth type", () => {
		expect(route({ entryType: "body_scan" })).toBe("measured");
	});

	it("never reaches on an escalated session", () => {
		expect(route({ isEscalation: true })).toBe("measured");
	});

	it("never reaches twice in the same calendar day", () => {
		expect(route({ profileReachedToday: true })).toBe("measured");
	});

	it("binds the same-day guard to the session that reached", () => {
		expect(
			route({ gapNamedThisSession: true, profileReachedToday: true })
		).toBe("holding");
		expect(
			route({
				atCap: true,
				gapNamedThisSession: true,
				profileReachedToday: true,
				specificity: 8,
			})
		).toBe("holding");
	});

	it("never holds on a suppressed session, at any turn including the cap", () => {
		for (const suppressor of [
			{ entryType: "body_scan" },
			{ isEscalation: true },
		]) {
			expect(route({ ...suppressor, gapNamedThisSession: true })).toBe(
				"measured"
			);
			expect(
				route({ ...suppressor, atCap: true, gapNamedThisSession: true })
			).toBe("measured");
		}
	});
});

describe("routeClaimStrength — holding", () => {
	it("holds when the reach went out and the signal is still faint", () => {
		expect(route({ gapNamedThisSession: true })).toBe("holding");
	});

	it("never opens a NEW reach at the cap, even inside the gate", () => {
		expect(route({ atCap: true })).not.toBe("reaching");
		expect(route({ atCap: true })).toBe("measured");
	});
});

describe("routeClaimStrength — the normal poles", () => {
	it("routes confident when confidence AND shape are both high", () => {
		expect(route({ confidence: 0.9, specificity: 8 })).toBe("confident");
	});

	it("floors a confident read back to measured on a 'not quite'", () => {
		expect(
			route({ confidence: 0.9, specificity: 8, userFeedback: "not_quite" })
		).toBe("measured");
		expect(
			route({ confidence: 0.9, specificity: 8, userFeedback: "say_more" })
		).toBe("confident");
	});
});
