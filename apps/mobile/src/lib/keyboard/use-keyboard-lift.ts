import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import {
	type SharedValue,
	useAnimatedStyle,
	useDerivedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
	keyboardHeight,
	liftBottom,
	restFor,
} from "@/lib/keyboard/keyboard-lift-math";

export interface KeyboardLift {
	bottom: SharedValue<number>;
	keyboard: SharedValue<number>;
	progress: SharedValue<number>;
	rest: number;
}

/** `restAt` is a bar's own space below it while the keyboard is down, when it isn't `restFor`'s. */
export function useKeyboardLift(restAt?: number): KeyboardLift {
	const insets = useSafeAreaInsets();
	const rest = restAt ?? restFor(insets.bottom);
	const { height, progress } = useReanimatedKeyboardAnimation();
	const keyboard = useDerivedValue(() => keyboardHeight(height.get()));
	const bottom = useDerivedValue(() => liftBottom(rest, keyboard.get()));
	return { bottom, keyboard, progress, rest };
}

export function useLiftStyle(lift: KeyboardLift) {
	const { bottom, rest } = lift;
	return useAnimatedStyle(() => ({
		transform: [{ translateY: rest - bottom.get() }],
	}));
}
