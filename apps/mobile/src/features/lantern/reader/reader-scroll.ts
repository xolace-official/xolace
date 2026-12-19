import {
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { AppState } from "react-native";
import type Animated from "react-native-reanimated";
import {
	type AnimatedRef,
	type SharedValue,
	useAnimatedReaction,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useReaderScreen } from "@/features/lantern/reader/reader-data";
import {
	leaveShare,
	placeKeeper,
} from "@/features/lantern/reader/reader-model";
import {
	READING_MODES,
	useReadingFonts,
} from "@/features/lantern/reader/reading-modes";

type Scroll = AnimatedRef<Animated.ScrollView>;

export function useScrollMoments(n: {
	opensAt: number | null;
	startAt: number | undefined;
	endAt: number;
	y: SharedValue<number>;
	maxScroll: number;
	scroll: Scroll;
}) {
	const { state, actions } = useReaderScreen();
	const { mode, size } = state.prefs;
	const fontsReady = useReadingFonts() || READING_MODES[mode].face === null;
	useOpenAt(n.opensAt, fontsReady, n.maxScroll, n.scroll);
	useStartAt(n.startAt, n.maxScroll, n.scroll);
	useKeepPlace(`${mode}:${size}:${fontsReady}`, n.y, n.maxScroll, n.scroll);
	useLeaveAt(n.y, n.maxScroll, actions.leaveAt);
	useReachEnd(n.y, n.endAt, actions.reachEnd);
}

function useOpenAt(
	share: number | null,
	fontsReady: boolean,
	maxScroll: number,
	scroll: Scroll
) {
	const done = useRef<boolean>(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: scrolls the reader (a native scroll view) back to where it was left, once the fonts and layout are ready.
	useEffect(() => {
		if (done.current || share === null || !fontsReady || maxScroll <= 0) {
			return;
		}
		done.current = true;
		scroll.current?.scrollTo({ animated: false, y: share * maxScroll });
	}, [share, fontsReady, maxScroll, scroll]);
}

const SETTLE_MS = 450;
function useStartAt(at: number | undefined, maxScroll: number, scroll: Scroll) {
	const done = useRef<boolean>(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that scrolls the reader (a native scroll view) to the asked-for place, once.
	useEffect(() => {
		if (done.current || at === undefined || maxScroll <= 0) {
			return;
		}
		const t = setTimeout(() => {
			done.current = true;
			scroll.current?.scrollTo({
				animated: false,
				y: at < 0 ? Math.max(0, maxScroll + at) : Math.min(at, maxScroll),
			});
		}, SETTLE_MS);
		return () => clearTimeout(t);
	}, [at, maxScroll, scroll]);
}

const REFLOW_MS = 300;

function useKeepPlace(
	layout: string,
	y: SharedValue<number>,
	maxScroll: number,
	scroll: Scroll
) {
	const was = useRef(layout);
	const [keeper] = useState(placeKeeper);
	// biome-ignore lint/plugin/no-unreasoned-effect: holds the reading place (the scroll view) through a reflow before paint, and a timer settles it.
	useLayoutEffect(() => {
		if (was.current === layout) {
			return;
		}
		was.current = layout;
		keeper.arm(y.get(), maxScroll);
		const t = setTimeout(keeper.settle, REFLOW_MS);
		return () => clearTimeout(t);
	}, [layout, maxScroll, y, keeper]);
	// biome-ignore lint/plugin/no-unreasoned-effect: scrolls the reader (a native scroll view) back to its held place once the new height is known.
	useEffect(() => {
		const to = keeper.sized(maxScroll);
		if (to !== null) {
			scroll.current?.scrollTo({ animated: false, y: to });
		}
	}, [maxScroll, scroll, keeper]);
}

function useLeaveAt(
	y: SharedValue<number>,
	maxScroll: number,
	leaveAt: (share: number | null) => void
) {
	const keep = useEffectEvent(() => leaveAt(leaveShare(y.get(), maxScroll)));
	// biome-ignore lint/plugin/no-unreasoned-effect: saves where the reader left the entry when the app goes to the background (AppState) or the reader closes.
	useEffect(() => {
		const sub = AppState.addEventListener("change", (next) => {
			if (next === "background") {
				keep();
			}
		});
		return () => {
			sub.remove();
			keep();
		};
	}, []);
}

function useReachEnd(
	y: SharedValue<number>,
	endAt: number,
	reachEnd: () => void
) {
	useAnimatedReaction(
		() => y.get() >= endAt,
		(now, was) => {
			if (now && !was) {
				scheduleOnRN(reachEnd);
			}
		}
	);
}
