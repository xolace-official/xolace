import { useEffect, useEffectEvent, useRef } from "react";
import type { AccessibilityActionEvent, PressableProps } from "react-native";
import { type SharedValue, useSharedValue } from "react-native-reanimated";
import { press } from "@/design/springs";
import { HOME } from "@/features/explore/copy";
import { HOME_TIMING } from "@/features/explore/explore-style";
import { useHome } from "@/features/explore/home/home-data";
import { tap } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

export interface Hold {
	a11y: Pick<PressableProps, "accessibilityActions" | "onAccessibilityAction">;
	hearing: boolean;
	press: Pick<
		PressableProps,
		"onPress" | "onPressIn" | "onPressOut" | "onLongPress" | "delayLongPress"
	>;
	pressed: SharedValue<number>;
}

export function useHoldToHear(
	key: string,
	slug: string | null,
	open: () => void
): Hold {
	const { state, actions } = useHome();
	const reduced = useEffectiveReducedMotion();
	const pressed = useSharedValue(0);
	const cap = useRef<ReturnType<typeof setTimeout> | null>(null);
	const on = slug !== null && state.canPreview;

	const end = () => {
		if (cap.current) {
			clearTimeout(cap.current);
			cap.current = null;
		}
		actions.hearEnd(key);
	};
	const endOnLeave = useEffectEvent(end);
	const start = () => {
		if (slug === null) {
			return;
		}
		tap();
		actions.hearStart(key, slug);
		if (cap.current) {
			clearTimeout(cap.current);
		}
		cap.current = setTimeout(end, HOME_TIMING.previewCapMs);
	};
	// biome-ignore lint/plugin/no-unreasoned-effect: ends a running preview (audio) if the card unmounts mid-hold.
	useEffect(
		() => () => {
			if (cap.current) {
				endOnLeave();
			}
		},
		[]
	);

	const base = {
		onPress: open,
		onPressIn: () => pressed.set(press(1, reduced)),
		onPressOut: () => {
			pressed.set(press(0, reduced));
			if (on) {
				end();
			}
		},
	};
	if (!on) {
		return { a11y: {}, hearing: false, press: base, pressed };
	}
	return {
		a11y: {
			accessibilityActions: [{ label: HOME.hearAction, name: "preview" }],
			onAccessibilityAction: (e: AccessibilityActionEvent) => {
				if (e.nativeEvent.actionName === "preview") {
					start();
				}
			},
		},
		hearing: state.hearing === key,
		press: {
			...base,
			delayLongPress: HOME_TIMING.holdMs,
			onLongPress: start,
		},
		pressed,
	};
}
