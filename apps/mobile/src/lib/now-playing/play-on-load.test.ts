import { describe, expect, it } from "vitest";
import { playStep } from "@/lib/now-playing/play-on-load";

const AWAKE = "not-the-only-one-awake";
const RAIN = "rain-on-a-tin-roof";
const IN = { locked: false, mint: "in", slug: AWAKE } as const;

describe("playStep", () => {
	it("shows a free listener the paywall before anything loads", () => {
		expect(
			playStep({ ...IN, loaded: null, locked: true, playing: false })
		).toBe("paywall");
		expect(playStep({ ...IN, loaded: RAIN, locked: true, playing: true })).toBe(
			"paywall"
		);
	});
});
