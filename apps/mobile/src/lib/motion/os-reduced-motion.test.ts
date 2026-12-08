import { describe, expect, it, vi } from "vitest";
import {
	liveOSReducedMotion,
	subscribeOSReducedMotion,
} from "./os-reduced-motion";

const emit: { change?: (value: boolean) => void } = {};

vi.mock("react-native", () => ({
	AccessibilityInfo: {
		addEventListener: vi.fn((_: string, handler: (value: boolean) => void) => {
			emit.change = handler;
			return { remove: vi.fn() };
		}),
		isReduceMotionEnabled: vi.fn(() => Promise.resolve(true)),
	},
	Platform: { OS: "ios" },
}));
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => false }));

describe("the OS reduce-motion store", () => {
	it("reports null (the launch value) until a read lands, then the live value", async () => {
		expect(liveOSReducedMotion()).toBeNull();
		const listener = vi.fn();
		const stop = subscribeOSReducedMotion(listener);
		await Promise.resolve();
		expect(liveOSReducedMotion()).toBe(true);
		expect(listener).toHaveBeenCalledTimes(1);
		stop();
	});
});
