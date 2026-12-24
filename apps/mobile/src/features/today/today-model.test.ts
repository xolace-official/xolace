import { describe, expect, it } from "vitest";
import { TODAY_HOLD_MS, todayHolds, todayReady } from "./today-model";

describe("todayHolds", () => {
	const loading = { offline: false, ready: false, waitedMs: 0 };

	it("lets go when the card's mode never resolves (RevenueCat or settingUp.get stuck)", () => {
		const stuck = todayReady({
			campfireSettled: true,
			kindling: null,
			kindlingEmpty: undefined,
			phase: "evening",
			rail: undefined,
			session: null,
			summary: { currentStreak: 3, displayName: "Ama" },
		});
		expect(stuck).toBe(false);
		expect(todayHolds({ ...loading, ready: stuck })).toBe(true);
		expect(
			todayHolds({ ...loading, ready: stuck, waitedMs: TODAY_HOLD_MS })
		).toBe(false);
		expect(todayHolds({ ...loading, offline: true, ready: stuck })).toBe(false);
	});
});
