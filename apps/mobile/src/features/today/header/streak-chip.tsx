import { useIsFocused } from "expo-router";
import { View } from "react-native";
import { Presets } from "react-native-pulsar";
import Animated, {
	Easing,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { Flame } from "@/components/shared/flame";
import { PressScale } from "@/components/shared/press-scale";
import { QUICK_ROLL_MS, RollDigits } from "@/components/shared/roll-digits";
import { keyframes } from "@/design/keyframes";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { playSessionComplete } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { useToday } from "../today-data";
import { easeOutFn } from "../today-motion";
import { useStreakIgnite } from "./use-streak-ignite";

const IGNITE_MS = 900;
const GLOW_MS = 1300;
const GLOW: readonly (readonly [number, number])[] = [
	[0, 0],
	[0.18, 1],
	[1, 0],
];
const DIGITS_LINE = 20;

interface Props {
	clock: SharedValue<number>;
	elevated?: boolean;
	reduced: boolean;
	running: boolean;
}

export function StreakChip({ clock, running, elevated, reduced }: Props) {
	const { state, actions } = useToday();
	const igniteGlow = `0 0 24px 6px ${useTokenColor("today-ignite-glow")}`;
	const focused = useIsFocused();
	const ignite = useSharedValue(1);
	const still = useSharedValue(0);
	const glow = useSharedValue(1);
	const count = state.streak?.count ?? 0;
	const shown = useStreakIgnite({
		count,
		focused,
		igniteKey: state.streak?.igniteKey ?? 0,
		play: () => {
			if (!elevated) {
				playSessionComplete();
			}
			if (reduced) {
				return;
			}
			const linear = { easing: Easing.linear, ...PLAY_AS_CHOSEN };
			ignite.set(0);
			ignite.set(withTiming(1, { duration: IGNITE_MS, ...linear }));
			glow.set(0);
			glow.set(withTiming(1, { duration: GLOW_MS, ...linear }));
		},
	});

	const glowStyle = useAnimatedStyle(() => ({
		opacity: keyframes(glow.get(), GLOW, easeOutFn),
	}));

	if (!state.streak) {
		return null;
	}

	return (
		<PressScale
			accessibilityHint={COPY.streakHint}
			accessibilityLabel={COPY.streakLabel(shown)}
			accessibilityRole="button"
			haptic={Presets.System.selection}
			onPress={actions.openStreak}
		>
			<Animated.View
				className="absolute inset-0 rounded-full"
				pointerEvents="none"
				style={[{ boxShadow: igniteGlow }, glowStyle]}
			/>
			{/* 38 tall, a pill; 9 / 12 sides, 5 between the flame and the digits. */}
			<View
				className={cn(
					"h-9.5 flex-row items-center gap-[5px] rounded-full bg-ember-wash pr-3 pl-[9px]",
					elevated && "border-[0.5px] border-white/90"
				)}
			>
				<Flame
					clock={running ? clock : still}
					ignite={ignite}
					reduced={reduced}
					running={running}
				/>
				{/* Plain views, not SwiftUI: a hosted number is left at a stale frame inside the press
				    scale and the header's transforms, and draws outside the pill. Pinned: the pill is 38 tall. */}
				<RollDigits
					className="text-ember-ink tabular-nums"
					durationMs={QUICK_ROLL_MS}
					lineHeight={DIGITS_LINE}
					maxScale={1}
					rollIn={false}
					value={shown}
					variant="callout"
					weight="bold"
				/>
			</View>
		</PressScale>
	);
}
