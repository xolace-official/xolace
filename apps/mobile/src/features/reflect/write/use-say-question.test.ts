/**
 * Failure modes: the last swap takes away the button a screen reader was on and leaves
 * it nowhere; a new question is read twice, or not at all.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useSayQuestion } from "./use-say-question";

vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const said = vi.hoisted(() => ({ announce: vi.fn(), focus: vi.fn() }));
vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("react-native", () => ({
	AccessibilityInfo: { sendAccessibilityEvent: said.focus },
}));
vi.mock("@/lib/announce", () => ({ announce: said.announce }));

const heading = { current: {} as never };
const at = (swaps: number, prompt: string, last = false) => ({
	heading,
	last,
	prompt,
	swaps,
});

beforeEach(() => {
	vi.clearAllMocks();
});

describe("a screen reader hears the question a swap put up", () => {
	it("after what it is reading, and nothing when Reflect opens or the button goes by itself", () => {
		const hook = renderHook(useSayQuestion, at(0, "one?"));
		hook.rerender(at(0, "one?", true));
		expect(said.announce).not.toHaveBeenCalled();
		hook.rerender(at(1, "two?"));
		hook.rerender(at(1, "two?", true));
		expect(said.announce.mock.calls).toEqual([["two?", { queue: true }]]);
		expect(said.focus).not.toHaveBeenCalled();
	});

	it("by moving to it, and not twice, when the button is gone", () => {
		const hook = renderHook(useSayQuestion, at(1, "two?"));
		vi.clearAllMocks();
		hook.rerender(at(2, "three?", true));
		expect(said.focus.mock.calls).toEqual([[heading.current, "focus"]]);
		expect(said.announce).not.toHaveBeenCalled();
	});
});
