import { useEffect, useEffectEvent, useState } from "react";
import { type SharedValue, useAnimatedReaction } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

const KEYBOARD_DOWN = 0.01;
/** Reflect focuses the field as it opens (`FOCUS_AFTER_MS`): by now a keyboard would be up. */
const NO_KEYBOARD_BY_MS = 1200;

/**
 * Over the keyboard with words picked, the swap button would take the feeling words'
 * room, so it steps aside. Only as the keyboard moves: a first pick sends it down, and
 * the button stays put. A draft with picks starts crowded, or the button would show
 * until the keyboard came; with a hardware keyboard none does, and it shows then.
 */
export function useCrowded(
	keyboard: SharedValue<number>,
	picked: boolean
): boolean {
	const [crowded, setCrowded] = useState(picked);
	const onKeyboard = (up: boolean) => setCrowded(up && picked);
	useAnimatedReaction(
		() => keyboard.get() > KEYBOARD_DOWN,
		(up, was) => {
			if (up !== (was ?? false)) {
				scheduleOnRN(onKeyboard, up);
			}
		}
	);
	const settle = useEffectEvent(() =>
		onKeyboard(keyboard.get() > KEYBOARD_DOWN)
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that brings the button back when no keyboard came up.
	useEffect(() => {
		const id = setTimeout(() => settle(), NO_KEYBOARD_BY_MS);
		return () => clearTimeout(id);
	}, []);
	return crowded;
}
