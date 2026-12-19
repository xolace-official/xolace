import { useEffect } from "react";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import { LinearGradient } from "@/components/shared/styled";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { COPY } from "../copy";
import type { SessionColors } from "../session-colors";
import { EASE, LAYOUT, SLIDER, T1 } from "../session-look";
import { appear, clamp01 } from "../timeline";
import type { MoodSlider } from "./use-mood-slider";

const K = LAYOUT.track;
const RAIL_STOPS = [0, 0.5, 1] as const;
const SWELL = { ...SLIDER.swellSpring, ...PLAY_AS_CHOSEN };

interface Props {
	clock: SharedValue<number>;
	colors: SessionColors;
	reduced: boolean;
	slider: MoodSlider;
	step: number | null;
	touched: SharedValue<number>;
	unsure: boolean;
	word: string;
}

function nudgeAt(u: number) {
	"worklet";
	const n = T1.nudge;
	if (u <= 0 || u >= 1) {
		return 0;
	}
	if (u < 0.3) {
		return n.a * EASE.nudge(u / 0.3);
	}
	if (u < 0.62) {
		return n.a + (n.b - n.a) * EASE.nudge((u - 0.3) / 0.32);
	}
	return n.b * (1 - EASE.nudge((u - 0.62) / 0.38));
}

export function MoodTrack(p: Props) {
	const { slider, clock, touched, colors, reduced, unsure, word, step } = p;
	const { pos, width, grab, gesture } = slider;
	const dim = useSharedValue(unsure ? SLIDER.dim : 1);
	// biome-ignore lint/plugin/no-unreasoned-effect: dims the track (a Reanimated shared value) while unsure.
	useEffect(() => {
		dim.set(
			withTiming(unsure ? SLIDER.dim : 1, {
				duration: SLIDER.dimMs,
				...PLAY_AS_CHOSEN,
			})
		);
	}, [unsure, dim]);

	const swell = useSharedValue(1);
	const grow = useSharedValue(1);
	useAnimatedReaction(
		() => grab.get(),
		(g, was) => {
			if (reduced || g === was) {
				return;
			}
			swell.set(withSpring(g ? SLIDER.swell : 1, SWELL));
			grow.set(
				withTiming(g ? SLIDER.thumbScale : 1, {
					duration: g ? SLIDER.thumbMs : SLIDER.thumbBackMs,
					...PLAY_AS_CHOSEN,
				})
			);
		}
	);

	const wrap = useAnimatedStyle(() => {
		const a = appear(clock.get(), T1.track.at, T1.track.ms, reduced);
		const rise = reduced ? 0 : T1.track.rise * (1 - EASE.rise(a.p));
		return {
			opacity: a.opacity * dim.get(),
			transform: [{ translateY: rise }],
		};
	});
	const rail = useAnimatedStyle(() => ({
		transform: [{ scaleY: swell.get() }],
	}));
	const thumb = useAnimatedStyle(() => {
		const n = T1.nudge;
		const u =
			touched.get() || reduced ? 0 : clamp01((clock.get() - n.at) / n.ms);
		const x = pos.get() * Math.max(0, width.get() - K.thumb) + nudgeAt(u);
		return { transform: [{ translateX: x }, { scale: grow.get() }] };
	});

	return (
		<Animated.View
			className="absolute"
			style={[{ height: K.height, left: K.side, right: K.side, top: 0 }, wrap]}
		>
			<GestureDetector gesture={gesture}>
				<View
					accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
					accessibilityLabel={COPY.sliderLabel}
					accessibilityRole="adjustable"
					accessibilityValue={{ text: word }}
					accessible
					className="flex-1"
					onAccessibilityAction={(e) =>
						slider.adjust(
							e.nativeEvent.actionName === "increment" ? 1 : -1,
							step
						)
					}
					onLayout={(e) => width.set(e.nativeEvent.layout.width)}
				>
					<Animated.View
						className="absolute"
						style={[
							{ height: K.rail, left: K.inset, right: K.inset, top: K.railTop },
							rail,
						]}
					>
						<LinearGradient
							className="flex-1 rounded-full"
							colors={colors.rail as [string, string, string]}
							end={{ x: 1, y: 0.5 }}
							locations={RAIL_STOPS}
							start={{ x: 0, y: 0.5 }}
						/>
					</Animated.View>
					<View
						className="absolute left-1/2 rounded-[1px] bg-subtle opacity-50"
						style={{
							height: K.notchH,
							marginLeft: -K.notchW / 2,
							top: K.notchTop,
							width: K.notchW,
						}}
					/>
					<Animated.View
						className="absolute left-0 rounded-full"
						style={[
							{
								backgroundColor: colors.thumb,
								boxShadow: `0 2px 10px ${colors.thumbShadow}, 0 0 0 0.5px ${colors.thumbRing}`,
								height: K.thumb,
								top: K.thumbTop,
								width: K.thumb,
							},
							thumb,
						]}
					/>
				</View>
			</GestureDetector>
		</Animated.View>
	);
}
