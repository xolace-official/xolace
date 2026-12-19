import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withTiming,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { clearOf } from "@/design/clear-of";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { useTokenColors } from "@/lib/use-token-color";
import { riseFn, TIMING } from "../today-motion";

const GLEAM = { at: 0.55, radius: 16 } as const;
const SOFT_RADIUS = 5;
const SOFT = { glyphs: 0.19, halo: 0.63 } as const;
const RISE = 7;
const WORD_GAP = "mr-2";

interface Props {
	intro: boolean;
	/** Late, the sky is night whatever the theme, so the words take the night's ink. */
	night: boolean;
	reduced: boolean;
	text: string;
	waiting: boolean;
}

export function Greeting({ text, intro, night, reduced, waiting }: Props) {
	const words = text.split(" ");
	return (
		<View
			accessibilityLabel={text}
			accessibilityRole="header"
			accessible
			className="mt-1.5 flex-row flex-wrap px-1"
		>
			{words.map((w, i) => (
				<Word
					gap={i < words.length - 1}
					index={i}
					// biome-ignore lint/suspicious/noArrayIndexKey: the words of one fixed greeting, in order
					key={i}
					night={night}
					play={intro && !reduced}
					text={w}
					waiting={waiting}
				/>
			))}
		</View>
	);
}

function Word({
	text,
	index,
	play,
	waiting,
	gap,
	night,
}: {
	text: string;
	index: number;
	play: boolean;
	waiting: boolean;
	gap: boolean;
	night: boolean;
}) {
	const [ink, gleam] = useTokenColors([
		night ? "night-ink" : "foreground",
		"today-gleam",
	]);
	const color = night ? "nightInk" : "foreground";
	const p = useSharedValue(play ? 0 : 1);

	// biome-ignore lint/plugin/no-unreasoned-effect: plays the greeting's word in (a Reanimated shared value).
	useEffect(() => {
		if (!play || waiting) {
			return;
		}
		p.set(
			withDelay(
				index * TIMING.wordGap,
				withTiming(1, {
					duration: TIMING.word,
					easing: Easing.linear,
					...PLAY_AS_CHOSEN,
				}),
				PLAY_AS_CHOSEN.reduceMotion
			)
		);
	}, [index, p, play, waiting]);

	const wrap = useAnimatedStyle(() => ({
		transform: [{ translateY: RISE * (1 - riseFn(p.get())) }],
	}));
	const sharp = useAnimatedStyle(() => {
		const a = riseFn(Math.min(1, p.get() / GLEAM.at));
		return { opacity: a * a };
	});
	const soft = useAnimatedStyle(() => {
		const a = riseFn(Math.min(1, p.get() / GLEAM.at));
		return { opacity: a * (1 - a) * 2 };
	});
	const glow = useAnimatedStyle(() => {
		const v = p.get();
		const up = riseFn(Math.min(1, v / GLEAM.at));
		const down = riseFn(Math.max(0, (v - GLEAM.at) / (1 - GLEAM.at)));
		return { opacity: v < GLEAM.at ? up : 1 - down };
	});

	const margin = gap ? WORD_GAP : undefined;
	if (!play) {
		return (
			<AppText
				className={margin}
				color={color}
				importantForAccessibility="no"
				variant="greeting"
			>
				{text}
			</AppText>
		);
	}
	return (
		<Animated.View
			className={margin}
			importantForAccessibility="no-hide-descendants"
			style={wrap}
		>
			<Animated.View className="absolute top-0 left-0" style={glow}>
				<AppText
					style={{
						color: gleam,
						textShadowColor: gleam,
						textShadowRadius: GLEAM.radius,
					}}
					variant="greeting"
				>
					{text}
				</AppText>
			</Animated.View>
			<Animated.View style={sharp}>
				<AppText color={color} variant="greeting">
					{text}
				</AppText>
			</Animated.View>
			<Animated.View className="absolute top-0 left-0" style={soft}>
				<AppText
					style={{
						color: clearOf(ink, SOFT.glyphs),
						textShadowColor: clearOf(ink, SOFT.halo),
						textShadowRadius: SOFT_RADIUS,
					}}
					variant="greeting"
				>
					{text}
				</AppText>
			</Animated.View>
		</Animated.View>
	);
}
