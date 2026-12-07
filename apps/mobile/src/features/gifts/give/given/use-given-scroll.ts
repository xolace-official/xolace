import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef } from "react";
import {
	type LayoutChangeEvent,
	Platform,
	type ScrollViewInstance,
} from "react-native";
import { givenScroll } from "./given-scroll-model";

/**
 * Opens the Give screen at "Gifts you've given" when `on` (a tap on "Your
 * gift was claimed", #1032). The sections above it load on their own time
 * and push it down, so it follows the section until the person scrolls.
 */
export function useGivenScroll(on: boolean) {
	const scroll = useRef<ScrollViewInstance>(null);
	// iOS draws the content under the header; Android starts it below.
	const header = useHeaderHeight();
	const headerHeight = Platform.OS === "ios" ? header : 0;
	const seen = useRef({
		contentHeight: 0,
		held: !on,
		sectionY: -1,
		viewportHeight: 0,
	});
	const follow = () => {
		const s = seen.current;
		if (s.held || s.sectionY < 0 || s.viewportHeight === 0) {
			return;
		}
		const to = givenScroll({ ...s, headerHeight });
		if (to === "end") {
			scroll.current?.scrollToEnd({ animated: false });
		} else {
			scroll.current?.scrollTo({ animated: false, y: to.y });
		}
	};
	return {
		onSectionLayout: (e: LayoutChangeEvent) => {
			seen.current.sectionY = e.nativeEvent.layout.y;
			follow();
		},
		scrollProps: {
			onContentSizeChange: (_width: number, height: number) => {
				seen.current.contentHeight = height;
				follow();
			},
			onLayout: (e: LayoutChangeEvent) => {
				seen.current.viewportHeight = e.nativeEvent.layout.height;
				follow();
			},
			onScrollBeginDrag: () => {
				seen.current.held = true;
			},
			ref: scroll,
		},
	};
}
