import { useIsFocused } from "expo-router";
import { type ReactNode, useEffect, useEffectEvent } from "react";
import { View } from "react-native";
import {
	DetachedSheet,
	useSheetClose,
} from "@/components/shared/detached-sheet";
import { playSoftPress } from "@/lib/haptics";
import { WELCOME_BACK } from "./copy";
import { GreetingCard } from "./greeting/greeting-card";
import { GreetingFace } from "./greeting/greeting-face";
import { useWelcomeBack } from "./welcome-back-data";

const SETTLE_TAP_MS = 320;

export function WelcomeBackScreen() {
	const { state, actions } = useWelcomeBack();
	const focused = useIsFocused();
	const { enter } = state;

	const closed = useEffectEvent(actions.closed);
	// biome-ignore lint/plugin/no-unreasoned-effect: closes the greeting (the episode store, Convex) on unmount.
	useEffect(() => () => closed(), []);

	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that plays the settle tap (haptics) once the sheet is in.
	useEffect(() => {
		if (!enter) {
			return;
		}
		const id = setTimeout(playSoftPress, SETTLE_TAP_MS);
		return () => clearTimeout(id);
	}, [enter]);

	const { landDeferred } = actions;
	// biome-ignore lint/plugin/no-unreasoned-effect: lands a row tick held while the screen was covered (the episode store), once it's in front.
	useEffect(() => {
		if (focused) {
			landDeferred();
		}
	}, [focused, landDeferred]);

	return (
		<DetachedSheet>
			<Dialog>
				<GreetingFace running={focused} />
				<GreetingCard />
			</Dialog>
		</DetachedSheet>
	);
}

function Dialog({ children }: { children: ReactNode }) {
	const close = useSheetClose();
	return (
		<View
			accessibilityLabel={WELCOME_BACK.a11y}
			accessibilityViewIsModal
			onAccessibilityEscape={close}
			testID="welcome-back"
		>
			{children}
		</View>
	);
}
