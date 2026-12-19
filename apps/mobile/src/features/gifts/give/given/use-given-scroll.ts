import { useHeaderHeight } from "expo-router/react-navigation";
import { useEffect, useEffectEvent, useRef } from "react";
import {
	type LayoutChangeEvent,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	Platform,
	type ScrollViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { givenScrollY } from "./given-scroll-model";

/**
 * Opens the Give screen at "Gifts you've given" for a tap on "Your gift was
 * claimed" (#1032), `tap` being that tap's key, and keeps it there until the
 * person touches the screen: the sections above load on their own time and
 * push it down, and iOS moves the offset itself once the header's room is
 * set, after the first layout. Each new tap, the screen already open or
 * not, follows again from where the layout already is.
 */
export function useGivenScroll(tap: string | undefined) {
	const on = tap !== undefined;
	const scroll = useRef<ScrollViewInstance>(null);
	// iOS draws the content under the header and adds room under it for the
	// home indicator (`contentInsetAdjustmentBehavior`); Android does neither.
	const ios = Platform.OS === "ios";
	const header = useHeaderHeight();
	const { bottom } = useSafeAreaInsets();
	const seen = useRef({
		contentHeight: 0,
		held: !on,
		sectionY: -1,
		viewportHeight: 0,
		y: -1,
	});
	const follow = () => {
		const s = seen.current;
		if (s.held || s.sectionY < 0 || s.viewportHeight === 0) {
			return;
		}
		s.y = givenScrollY({
			...s,
			bottomInset: ios ? bottom : 0,
			headerHeight: ios ? header : 0,
		});
		scroll.current?.scrollTo({ animated: false, y: s.y });
	};
	const release = () => {
		seen.current.held = true;
	};
	const followAgain = useEffectEvent(() => {
		seen.current.held = false;
		follow();
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: scrolls the native ScrollView to the given gifts for each new tap on the claimed notice.
	useEffect(() => {
		if (tap !== undefined) {
			followAgain();
		}
	}, [tap]);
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
			// Only while following: a move nobody touched is iOS's, so undo it.
			onScroll: on
				? (e: NativeSyntheticEvent<NativeScrollEvent>) => {
						const { held, y } = seen.current;
						if (!held && y >= 0 && e.nativeEvent.contentOffset.y !== y) {
							follow();
						}
					}
				: undefined,
			onTouchStart: release,
			ref: scroll,
			// givenScrollY clamps; React Native's clamp would stop short on iOS.
			scrollToOverflowEnabled: true,
		},
	};
}
