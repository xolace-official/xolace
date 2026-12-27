import { KeyboardAwareLegendList } from "@legendapp/list/keyboard";
import type { LegendListRef } from "@legendapp/list/react-native";
import type { ComponentProps, Ref } from "react";
import {
	KeyboardController,
	useKeyboardHandler,
} from "react-native-keyboard-controller";
import {
	type SharedValue,
	useDerivedValue,
	useSharedValue,
} from "react-native-reanimated";
import type { TimelineRow } from "./rows";

/**
 * The list, made with the keyboard up or down. `KeyboardChatScrollView` only learns the keyboard's
 * height from its next move, so one made while it is up, as they go to a message or send from an
 * older part, would end behind it. Until that move, the inset here makes up for it.
 */
export function KeyboardList({
	composerGrowth,
	keyboardOffset,
	...list
}: ComponentProps<typeof KeyboardAwareLegendList<TimelineRow>> & {
	composerGrowth: SharedValue<number>;
	keyboardOffset: number;
	ref?: Ref<LegendListRef>;
}) {
	const unknown = useSharedValue(
		Math.max(0, KeyboardController.state().height - keyboardOffset)
	);
	useKeyboardHandler(
		{
			onStart: () => {
				"worklet";
				unknown.set(0);
			},
		},
		[]
	);
	const inset = useDerivedValue(() => composerGrowth.get() + unknown.get());
	return (
		<KeyboardAwareLegendList
			{...list}
			contentInsetEndAdjustment={inset}
			keyboardOffset={keyboardOffset}
		/>
	);
}
