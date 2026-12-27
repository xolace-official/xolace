import { useEffect, useRef } from "react";
import {
	AccessibilityInfo,
	findNodeHandle,
	type TextInstance,
	type ViewInstance,
} from "react-native";

// Long enough for a view that just mounted (a swapped-in panel, a new window's first
// frame) to be in the accessibility tree; short enough not to read as a delay.
const SETTLE_MS = 120;

/**
 * Moves VoiceOver or TalkBack to the view this ref is on once it shows, while `when` holds. A
 * number moves it again each time it is another one.
 * For content swapped in place, where the screen reader would otherwise stay on a view
 * that has gone and say nothing.
 */
export function useScreenReaderFocus<T extends ViewInstance | TextInstance>(
	when: boolean | number
) {
	const ref = useRef<T | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: moves VoiceOver/TalkBack focus after the view settles (AccessibilityInfo).
	useEffect(() => {
		if (!when) {
			return;
		}
		const timer = setTimeout(() => {
			const tag = ref.current ? findNodeHandle(ref.current) : null;
			if (tag) {
				AccessibilityInfo.setAccessibilityFocus(tag);
			}
		}, SETTLE_MS);
		return () => clearTimeout(timer);
	}, [when]);
	return ref;
}
