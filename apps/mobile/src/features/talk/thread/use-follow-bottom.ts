import { useEffect, useRef } from "react";
import type { LayoutChangeEvent } from "react-native";
import Animated, {
	type DerivedValue,
	scrollTo,
	useAnimatedRef,
	useFrameCallback,
	useScrollOffset,
	useSharedValue,
} from "react-native-reanimated";

const REATTACH_PT = 40;
const GLIDE_MS = 200;
const MAX_SPEED = 2000;
const TAIL_MS = 600;

interface Options {
	inset: DerivedValue<number>;
	live: boolean;
	reduced: boolean;
}

export function useFollowBottom({ live, reduced, inset }: Options) {
	const scrollRef = useAnimatedRef<Animated.ScrollView>();
	const offset = useScrollOffset(scrollRef);
	const content = useSharedValue(0);
	const viewport = useSharedValue(0);
	const following = useSharedValue(true);
	const dragging = useSharedValue(false);
	const jump = useSharedValue(reduced);
	const y = useSharedValue(0);
	const tail = useRef<ReturnType<typeof setTimeout>>(undefined);

	const bottom = () => {
		"worklet";
		return Math.max(0, content.get() - viewport.get() + inset.get());
	};

	const loop = useFrameCallback(({ timeSincePreviousFrame }) => {
		if (!following.get() || dragging.get()) {
			return;
		}
		if (offset.get() > y.get()) {
			y.set(offset.get());
		}
		const max = bottom();
		const diff = max - y.get();
		if (Math.abs(diff) < 0.5) {
			return;
		}
		if (jump.get() || diff < 0) {
			y.set(max);
		} else {
			const dt = timeSincePreviousFrame ?? 16;
			const k = 1 - Math.exp(-dt / GLIDE_MS);
			y.set(
				y.get() +
					Math.min(
						Math.max(diff * k, Math.min(diff, 0.5)),
						(MAX_SPEED * dt) / 1000
					)
			);
		}
		scrollTo(scrollRef, 0, y.get(), false);
	}, false);

	// biome-ignore lint/plugin/no-unreasoned-effect: hands reduced motion to the follow worklet (a Reanimated shared value).
	useEffect(() => {
		jump.set(reduced);
	}, [jump, reduced]);

	// biome-ignore lint/plugin/no-unreasoned-effect: runs the follow-the-bottom frame callback while the line is live, and a timer stops it after.
	useEffect(() => {
		if (!live) {
			return;
		}
		clearTimeout(tail.current);
		y.set(offset.get());
		loop.setActive(true);
		return () => {
			tail.current = setTimeout(() => loop.setActive(false), TAIL_MS);
		};
	}, [live, loop, offset, y]);

	// biome-ignore lint/plugin/no-unreasoned-effect: clears the tail timer on unmount.
	useEffect(() => () => clearTimeout(tail.current), []);

	const settle = () => {
		dragging.set(false);
		following.set(bottom() - offset.get() < REATTACH_PT);
		y.set(offset.get());
	};

	return {
		onContentSizeChange: (_w: number, h: number) => {
			content.set(h);
			if (!live && following.get() && !dragging.get()) {
				scrollRef.current?.scrollToEnd({ animated: !reduced });
			}
		},
		onDragStart: () => dragging.set(true),
		onLayout: (e: LayoutChangeEvent) =>
			viewport.set(e.nativeEvent.layout.height),
		onSettle: settle,
		scrollRef,
	};
}
