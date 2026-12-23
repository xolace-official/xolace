import { createContext, use, useState } from "react";
import {
	type SharedValue,
	useAnimatedReaction,
	useDerivedValue,
	useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

export interface TodayFrameValue {
	/** How far down the window content shows clear of the tab bar and mini player. */
	fold: number;
	intro: boolean;
	live: boolean;
	low: boolean;
	reduced: boolean;
	scrollY: SharedValue<number>;
	viewH: number;
	waiting: boolean;
}

export const TodayFrame = createContext<TodayFrameValue | null>(null);

export function useTodayFrame(): TodayFrameValue {
	const frame = use(TodayFrame);
	if (!frame) {
		throw new Error("useTodayFrame outside Today");
	}
	return frame;
}

export function useOnScreen(
	top: SharedValue<number>,
	height: number
): SharedValue<boolean> {
	const { scrollY, viewH } = useTodayFrame();
	return useDerivedValue(() => {
		const y = scrollY.get();
		return top.get() < y + viewH && top.get() + height > y;
	});
}

/** Whether a bottom edge has been laid out and sits clear of the tab bar and mini player. */
export function useAboveFold(bottom: SharedValue<number>): boolean {
	const { fold, scrollY } = useTodayFrame();
	const [above, setAbove] = useState(false);
	useAnimatedReaction(
		() => bottom.get() > scrollY.get() && bottom.get() < scrollY.get() + fold,
		(now, before) => {
			if (now !== (before ?? false)) {
				scheduleOnRN(setAbove, now);
			}
		}
	);
	return above;
}

export function useShown(onScreen: SharedValue<boolean>): boolean {
	const [shown, setShown] = useState(true);
	useAnimatedReaction(
		() => onScreen.get(),
		(now, before) => {
			if (now !== before) {
				scheduleOnRN(setShown, now);
			}
		}
	);
	return shown;
}

export function useScrolledPast(
	scrollY: SharedValue<number>,
	at: number,
	hysteresis = 0
): boolean {
	const [past, setPast] = useState(false);
	const on = useSharedValue(false);
	useAnimatedReaction(
		() => scrollY.get(),
		(y) => {
			const now = on.get() ? y > at - hysteresis : y > at;
			if (now === on.get()) {
				return;
			}
			on.set(now);
			scheduleOnRN(setPast, now);
		}
	);
	return past;
}
