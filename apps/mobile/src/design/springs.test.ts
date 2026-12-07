import { describe, expect, it, vi } from "vitest";
import { press, REDUCED_FADE_MS, spring } from "./springs";

vi.mock("react-native-reanimated", () => import("./testing/reanimated-stub"));

describe("motion played as chosen", () => {
	it("spring(): the 200 ms fade when reduced, played even under ReducedMotionConfig", () => {
		expect(spring("glide", 1, true)).toEqual({
			config: { duration: REDUCED_FADE_MS, reduceMotion: "never" },
			kind: "timing",
			to: 1,
		});
	});

	it("press(): reduced, applied at once", () => {
		expect(press(0.96, true)).toBe(0.96);
	});
});
