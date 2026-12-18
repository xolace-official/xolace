// One clock for every Flux on screen: a single UI-thread animation instead of a frame callback
// per face. It runs while anything holds it and stops when the last holder lets go.
import { useEffect } from "react";
import {
	cancelAnimation,
	Easing,
	makeMutable,
	ReduceMotion,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/** Seconds since the clock first ran. */
export const faceClock = makeMutable(0);
/** Stands in for the clock where nothing should move (reduced motion, off screen). */
export const stillClock = makeMutable(0);

const LAP_S = 24 * 60 * 60;
const MS = 1000;
let holders = 0;

function run() {
	if (holders === 0) {
		return;
	}
	const from = faceClock.get();
	faceClock.set(
		withTiming(
			from + LAP_S,
			{
				duration: LAP_S * MS,
				easing: Easing.linear,
				reduceMotion: ReduceMotion.Never,
			},
			(finished) => {
				if (finished) {
					scheduleOnRN(run);
				}
			}
		)
	);
}

function hold(): () => void {
	holders += 1;
	if (holders === 1) {
		run();
	}
	return () => {
		holders -= 1;
		if (holders === 0) {
			cancelAnimation(faceClock);
		}
	};
}

/** Keep the shared clock running while `active`. */
export function useHoldClock(active: boolean) {
	// biome-ignore lint/plugin/no-unreasoned-effect: holds the shared face clock (a Reanimated animation) running while active.
	useEffect(() => (active ? hold() : undefined), [active]);
}
