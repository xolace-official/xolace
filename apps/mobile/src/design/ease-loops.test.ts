import { describe, expect, it, vi } from "vitest";
import { NONE } from "./ease";
import { loopOrSettle, loopProps, SETTLE_BACK_MS } from "./ease-loops";

vi.mock("react-native-reanimated", () => import("./testing/reanimated-stub"));
vi.mock("react-native-ease/uniwind", () => ({ EaseView: () => null }));

describe("loopProps", () => {
	it("reduced: no loop, the element rests at `from`", () => {
		const from = { scale: 1, translateX: 0 };
		const to = { scale: 1.07, translateX: 16 };
		expect(loopProps({ from, periodMs: 12_000, reduced: true, to })).toEqual({
			animate: from,
			initialAnimate: from,
			transition: NONE,
		});
	});
});

describe("loopOrSettle", () => {
	it("stopped: eases back to `from` and stops (no `paused`)", () => {
		const from = { opacity: 0.7 };
		const to = { opacity: 1 };
		const props = loopOrSettle({
			from,
			periodMs: 1800,
			reduced: false,
			running: false,
			to,
		});
		expect(props.animate).toEqual(from);
		expect(props.transition).toMatchObject({
			duration: SETTLE_BACK_MS,
			type: "timing",
		});
	});
});
