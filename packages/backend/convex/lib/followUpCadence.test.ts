import { describe, expect, it } from "vitest";
import {
	abandonRequiresFollowUp,
	classifierFlaggedFollowUp,
	computeRequiresFollowUp,
	followUpTier,
	shouldEmitReturn,
	shouldSupersede,
} from "./followUpCadence";

describe("followUpTier", () => {
	it("maps safeguard crisis to acute (overrides everything)", () => {
		expect(followUpTier({ intensity: 2, safeguardLevel: "crisis" })).toBe(
			"acute"
		);
	});

	it("maps safeguard elevated to elevated", () => {
		expect(followUpTier({ intensity: 3, safeguardLevel: "elevated" })).toBe(
			"elevated"
		);
	});

	it("maps gave_up to elevated regardless of intensity", () => {
		expect(followUpTier({ confirmationState: "gave_up", intensity: 2 })).toBe(
			"elevated"
		);
	});
});

describe("shouldSupersede (weight-aware)", () => {
	it("lower weight does NOT supersede (standard cannot cancel acute)", () => {
		expect(shouldSupersede("standard", "acute")).toBe(false);
		expect(shouldSupersede("elevated", "acute")).toBe(false);
	});
});

describe("computeRequiresFollowUp", () => {
	it("true when escalationTriggered (belt and braces)", () => {
		expect(computeRequiresFollowUp({ escalationTriggered: true })).toBe(true);
	});
});

describe("abandonRequiresFollowUp — IRON rule (T13 regression)", () => {
	it("abandon WITHOUT escalation → NO follow-up", () => {
		expect(abandonRequiresFollowUp({ escalationTriggered: false })).toBe(false);
		expect(abandonRequiresFollowUp({})).toBe(false);
		expect(abandonRequiresFollowUp({ escalationTriggered: null })).toBe(false);
	});

	it("abandon WITH escalation → starts a follow-up", () => {
		expect(abandonRequiresFollowUp({ escalationTriggered: true })).toBe(true);
	});
});

describe("shouldEmitReturn (gap guard)", () => {
	const created = 1_000_000;
	const gap = 8 * 60 * 60 * 1000;

	it("never emits for a non-pending card (no re-send after ready)", () => {
		expect(
			shouldEmitReturn({
				cardCreatedAt: created,
				cardStatus: "ready",
				minGapMs: gap,
				now: created + 10 * gap,
			})
		).toBe(false);
	});
});

describe("classifierFlaggedFollowUp", () => {
	it("an older row with only a reason was a yes; with nothing, a no", () => {
		expect(classifierFlaggedFollowUp({ followUpReason: "grief" })).toBe(true);
		expect(classifierFlaggedFollowUp({})).toBe(false);
		expect(classifierFlaggedFollowUp(null)).toBe(false);
	});
});
