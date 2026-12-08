/**
 * Opening Give a gift at "Gifts you've given" from the claimed push (#1032).
 * Failure mode: the screen is already open when the push is tapped (or
 * tapped again), and the page stays where it was.
 */
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useGivenScroll } from "./use-given-scroll";

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-router/react-navigation", () => ({ useHeaderHeight: () => 0 }));
vi.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ bottom: 0 }),
}));

const SECTION_Y = 900;

/** Draws the screen: a viewport over long content, the section far down. */
function drawn(tap: string | undefined) {
	const scrollTo = vi.fn();
	const hook = renderHook(
		(props: { tap: string | undefined }) => useGivenScroll(props.tap),
		{
			tap,
		}
	);
	const { scrollProps, onSectionLayout } = hook.result();
	scrollProps.ref.current = { scrollTo } as never;
	act(() => {
		scrollProps.onLayout({
			nativeEvent: { layout: { height: 800 } },
		} as never);
		scrollProps.onContentSizeChange(0, 2400);
		onSectionLayout({ nativeEvent: { layout: { y: SECTION_Y } } } as never);
	});
	return { hook, scrollTo };
}

describe("useGivenScroll", () => {
	it("opens at the section when the push opens the screen", () => {
		const { hook, scrollTo } = drawn("1");
		expect(scrollTo).toHaveBeenLastCalledWith({
			animated: false,
			y: SECTION_Y,
		});
		hook.unmount();
	});

	it("stays put when the screen is opened by hand", () => {
		const { hook, scrollTo } = drawn(undefined);
		expect(scrollTo).not.toHaveBeenCalled();
		hook.unmount();
	});

	it("scrolls to the section when the push is tapped with the screen already open", () => {
		const { hook, scrollTo } = drawn(undefined);
		act(() => hook.result().scrollProps.onTouchStart());

		hook.rerender({ tap: "1" });

		expect(scrollTo).toHaveBeenLastCalledWith({
			animated: false,
			y: SECTION_Y,
		});
		hook.unmount();
	});

	it("scrolls to the section again on a second tap, after the person scrolled away", () => {
		const { hook, scrollTo } = drawn("1");
		act(() => hook.result().scrollProps.onTouchStart());
		scrollTo.mockClear();

		hook.rerender({ tap: "2" });

		expect(scrollTo).toHaveBeenLastCalledWith({
			animated: false,
			y: SECTION_Y,
		});
		hook.unmount();
	});
});
