import { describe, expect, it, vi } from "vitest";
import { fadeUp, riseIn } from "./entering";

vi.mock("react-native-reanimated", () => import("./testing/reanimated-stub"));
vi.mock("react-native-ease/uniwind", () => ({ EaseView: () => null }));

const REDUCED_ENTER = { motion: "never", ms: 200 };

describe("Reanimated enters (each played as chosen: reduceMotion never)", () => {
	it("reduced: the 200 ms fade, played even under ReducedMotionConfig", () => {
		expect(riseIn(300, true)).toMatchObject(REDUCED_ENTER);
		expect(fadeUp(300, 500, 20, true)).toMatchObject(REDUCED_ENTER);
	});
});
