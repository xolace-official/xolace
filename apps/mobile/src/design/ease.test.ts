import { describe, expect, it, vi } from "vitest";
import { NONE, REDUCED, stateTransition } from "./ease";

vi.mock("react-native-reanimated", () => import("./testing/reanimated-stub"));
vi.mock("react-native-ease/uniwind", () => ({ EaseView: () => null }));

describe("stateTransition", () => {
	const normal = { damping: 15.5, stiffness: 240, type: "spring" } as const;

	it("reduced: opacity fades, everything else applies at once", () => {
		expect(stateTransition(true, normal)).toEqual({
			default: NONE,
			opacity: REDUCED,
		});
	});
});
