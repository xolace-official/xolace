import { describe, expect, it, vi } from "vitest";
import { NONE } from "./ease";
import { usePhasedBreath } from "./ease-breath";

vi.mock("react-native-reanimated", () => import("./testing/reanimated-stub"));
vi.mock("react-native-ease/uniwind", () => ({ EaseView: () => null }));
vi.mock("react", () => ({
	useState: (init: unknown) => [
		typeof init === "function" ? init() : init,
		() => undefined,
	],
}));

describe("usePhasedBreath, first render", () => {
	const from = { opacity: 0.4 };
	const to = { opacity: 1 };
	const breath = {
		from,
		mix: (k: number) => ({ opacity: 0.4 + 0.6 * k }),
		periodMs: 2400,
		phaseMs: 600,
		reduced: false,
		running: true,
		to,
	};
	const resting = { animate: from, initialAnimate: from, transition: NONE };

	it("rests at `from` when stopped, reduced, or with no period (no NaN)", () => {
		expect(usePhasedBreath({ ...breath, running: false }).props).toEqual(
			resting
		);
		expect(usePhasedBreath({ ...breath, reduced: true }).props).toEqual(
			resting
		);
		expect(usePhasedBreath({ ...breath, periodMs: 0 }).props).toEqual(resting);
	});
});
