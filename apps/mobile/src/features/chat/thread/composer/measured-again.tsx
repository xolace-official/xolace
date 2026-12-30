import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { useKeyboardHandler } from "react-native-keyboard-controller";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";

/**
 * SwiftUI works out where its controls are when it lays them out, and doesn't see the keyboard
 * move the view around them: VoiceOver then looks for Send under the keyboard. So each time the
 * keyboard comes to rest somewhere else, this makes them narrower by a hair, or gives it back, on
 * the UI thread, and SwiftUI lays them out again.
 */
export function MeasuredAgain({ children }: { children: ReactNode }) {
	// Nowhere yet: a chat can open with the keyboard up, so its first rest counts, wherever it is.
	const rested = useSharedValue(-1);
	const hair = useSharedValue(0);
	useKeyboardHandler(
		{
			onEnd: ({ height }) => {
				"worklet";
				// It can come to rest twice in one place, and two changes would undo each other.
				if (height !== rested.get()) {
					rested.set(height);
					hair.set(hair.get() === 0 ? StyleSheet.hairlineWidth : 0);
				}
			},
		},
		[]
	);
	const width = useAnimatedStyle(() => ({ paddingRight: hair.get() }));
	return <Animated.View style={width}>{children}</Animated.View>;
}
