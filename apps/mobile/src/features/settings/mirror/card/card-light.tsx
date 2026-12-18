import { useEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { ToneArt } from "@/features/settings/mirror/card/tone-art";
import {
	type Palette,
	usePalette,
} from "@/features/settings/mirror/card/tone-defs";
import { TONES } from "@/features/settings/mirror/copy";
import type { MirrorTone } from "@/features/settings/mirror/mirror-model";

const FADE = { duration: 350, ...PLAY_AS_CHOSEN };

function Layer(p: {
	tone: MirrorTone;
	on: boolean;
	reduced: boolean;
	w: number;
	h: number;
	dark: boolean;
	c: Palette;
}) {
	const { on, reduced } = p;
	const o = useSharedValue(on ? 1 : 0);
	// biome-ignore lint/plugin/no-unreasoned-effect: fades the light (a Reanimated shared value) on and off.
	useEffect(() => {
		const to = on ? 1 : 0;
		o.set(reduced ? to : withTiming(to, FADE));
	}, [on, reduced, o]);
	const style = useAnimatedStyle(() => ({ opacity: o.get() }));
	return (
		<Animated.View
			pointerEvents="none"
			style={[StyleSheet.absoluteFill, style]}
		>
			<ToneArt c={p.c} dark={p.dark} h={p.h} tone={p.tone} w={p.w} />
		</Animated.View>
	);
}

export function CardLight({
	shown,
	reduced,
	w,
	h,
	dark,
}: {
	shown: MirrorTone;
	reduced: boolean;
	w: number;
	h: number;
	dark: boolean;
}) {
	const c = usePalette();
	return TONES.map((t) => (
		<Layer
			c={c}
			dark={dark}
			h={h}
			key={t.id}
			on={t.id === shown}
			reduced={reduced}
			tone={t.id}
			w={w}
		/>
	));
}
