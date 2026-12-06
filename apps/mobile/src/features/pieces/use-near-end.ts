import { useRef } from "react";
import type {
	LayoutChangeEvent,
	NativeScrollEvent,
	NativeSyntheticEvent,
} from "react-native";
import { nearEnd } from "./piece-list-model";

/** How often a scroll is measured, in ms: often enough to load ahead of the end. */
const MEASURE_EVERY_MS = 100;

/**
 * A scroll view's props that call `onNear` whenever its end is near: as it
 * scrolls, as it lays out, and as its content grows, so a list too short to
 * scroll still asks. Pass nothing while there is nothing to ask for.
 */
export function useNearEnd(onNear: (() => void) | undefined) {
	const at = useRef({ content: 0, offset: 0, viewport: 0 });
	const measured = (next: Partial<typeof at.current>) => {
		Object.assign(at.current, next);
		if (onNear && nearEnd(at.current)) {
			onNear();
		}
	};
	return {
		onContentSizeChange: (_width: number, height: number) =>
			measured({ content: height }),
		onLayout: (e: LayoutChangeEvent) =>
			measured({ viewport: e.nativeEvent.layout.height }),
		onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) =>
			measured({ offset: e.nativeEvent.contentOffset.y }),
		scrollEventThrottle: MEASURE_EVERY_MS,
	};
}
