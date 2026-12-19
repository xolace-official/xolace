import { useEffect, useRef } from "react";
import {
	Easing,
	useAnimatedReaction,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { T } from "../peers-look";
import { arrivalEnd } from "./arrival-end";
import { landedAt, readAt } from "./arrival-time";

interface Events {
	onLand: (count: number) => void;
	onRead: () => void;
	onUi: () => void;
}

interface Args {
	events: Events;
	hold?: number;
	n: number;
	ready: boolean;
	words: number;
}

export function useArrival({ ready, n, words, hold, events }: Args) {
	const end = arrivalEnd(words, n);
	const arrive = useSharedValue(0);
	const ev = useRef(events);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the arrival's events reading this render's handlers; the animated reactions' worklets capture them and run them through `scheduleOnRN`, so they can't be effect events.
	useEffect(() => {
		ev.current = events;
	});

	// biome-ignore lint/plugin/no-unreasoned-effect: runs the cards' arrival clock (a Reanimated shared value).
	useEffect(() => {
		if (!ready) {
			arrive.set(0);
			return;
		}
		if (hold !== undefined) {
			arrive.set(Math.min(hold, end));
			return;
		}
		arrive.set(0);
		arrive.set(
			withTiming(end, {
				duration: end,
				easing: Easing.linear,
				...PLAY_AS_CHOSEN,
			})
		);
	}, [ready, hold, end, arrive]);

	const land = (c: number) => ev.current.onLand(c);
	const ui = () => ev.current.onUi();
	const read = () => ev.current.onRead();
	const readFrom = readAt(n);
	useAnimatedReaction(
		() => landedAt(arrive.get(), n),
		(c, was) => {
			if (c > 0 && c !== was) {
				scheduleOnRN(land, c);
			}
		}
	);
	useAnimatedReaction(
		() => ready && arrive.get() >= T.first,
		(on, was) => {
			if (on && !was) {
				scheduleOnRN(ui);
			}
		}
	);
	useAnimatedReaction(
		() => n > 0 && arrive.get() >= readFrom,
		(on, was) => {
			if (on && !was) {
				scheduleOnRN(read);
			}
		}
	);
	return { arrive, end };
}
