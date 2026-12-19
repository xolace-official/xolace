import { useEffect } from "react";
import Animated, {
	Easing,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
	withSequence,
	withTiming,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { FLASH, WRITE_IN } from "../motion";
import type { Seg } from "../reflect-model";
import { QUOTE_TEXT } from "../your-words";
import { progress } from "./curves";

export interface Band {
	h: number;
	key: string;
	pair: number;
	w: number;
	x: number;
	y: number;
}
const BAND_TOP = 0.264;
const BAND_H = 0.7;
const BAND_GROW = Easing.bezierFn(0.3, 0, 0.2, 1);
export const QUOTE_LINES = 4;

interface BandProps {
	at: number;
	band: Band;
	e: SharedValue<number>;
	flashColor: string;
	flashN: number;
}

export function MarkBand({ band, e, at, flashN, flashColor }: BandProps) {
	const flash = useSharedValue(0);
	// biome-ignore lint/plugin/no-unreasoned-effect: flashes the quote band (a Reanimated shared value) each time it's tapped.
	useEffect(() => {
		if (!flashN) {
			return;
		}
		flash.set(
			withSequence(
				withTiming(1, { duration: FLASH.outMs, ...PLAY_AS_CHOSEN }),
				withTiming(0, { duration: FLASH.fadeMs, ...PLAY_AS_CHOSEN })
			)
		);
	}, [flashN, flash]);
	const grow = useAnimatedStyle(() => ({
		transform: [
			{ scaleX: BAND_GROW(progress(e.get(), at, WRITE_IN.band)) },
			{ scaleY: 1 + FLASH.grow * flash.get() },
		],
	}));
	const lit = useAnimatedStyle(() => ({ opacity: flash.get() }));
	const box = {
		height: band.h * BAND_H,
		left: band.x,
		top: band.y + band.h * BAND_TOP,
		transformOrigin: "0% 50%",
		width: band.w,
	} as const;
	return (
		<Animated.View className="absolute rounded-[3px] bg-mk" style={[box, grow]}>
			<Animated.View
				className="absolute inset-0 rounded-[3px]"
				style={[{ backgroundColor: flashColor }, lit]}
			/>
		</Animated.View>
	);
}

interface InkProps {
	at: number;
	e: SharedValue<number>;
	pair: number;
	segs: readonly Seg[];
}

export function InkPhrase({ segs, pair, e, at }: InkProps) {
	const style = useAnimatedStyle(() => ({
		opacity: progress(e.get(), at, WRITE_IN.band),
	}));
	return (
		<Animated.View
			accessibilityElementsHidden
			className="absolute inset-0"
			importantForAccessibility="no-hide-descendants"
			pointerEvents="none"
			style={style}
		>
			<AppText numberOfLines={QUOTE_LINES} style={QUOTE_TEXT} variant="callout">
				{segs.map(([s, p], i) => (
					<AppText
						className={p === pair ? undefined : "text-clear"}
						// biome-ignore lint/suspicious/noArrayIndexKey: the segments of one fixed quote, in order
						key={i}
						style={QUOTE_TEXT}
						variant="callout"
					>
						{s}
					</AppText>
				))}
			</AppText>
		</Animated.View>
	);
}
