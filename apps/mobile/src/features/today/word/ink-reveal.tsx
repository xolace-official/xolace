import { Canvas, RadialGradient, Rect, vec } from "@shopify/react-native-skia";
import { useEffect, useEffectEvent } from "react";
import {
	useDerivedValue,
	useSharedValue,
	withDelay,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { EASE_INK } from "../today-motion";

const ORIGIN = { x: 0.08, y: 0.5 } as const;
const EDGE = 0.16;
const TO = 1.5;
const DELAY_MS = 450;
const MS = 2400;
const PREMUL = 1;

interface Props {
	cover: string;
	h: number;
	onCovered: () => void;
	onDone: () => void;
	w: number;
}

export function InkReveal({ w, h, cover, onCovered, onDone }: Props) {
	const r = useSharedValue(0);
	const reach = Math.hypot(w * (1 - ORIGIN.x), h * ORIGIN.y);

	const done = useEffectEvent(onDone);
	const covered = useEffectEvent(onCovered);
	// biome-ignore lint/plugin/no-unreasoned-effect: waits two frames (requestAnimationFrame) for the cover to draw, then reports it covered.
	useEffect(() => {
		let second = 0;
		const first = requestAnimationFrame(() => {
			second = requestAnimationFrame(() => covered());
		});
		return () => {
			cancelAnimationFrame(first);
			cancelAnimationFrame(second);
		};
	}, []);

	// biome-ignore lint/plugin/no-unreasoned-effect: plays the ink reveal (a Reanimated shared value), then reports it done.
	useEffect(() => {
		const finish = () => done();
		r.set(
			withDelay(
				DELAY_MS,
				withTiming(
					TO,
					{ duration: MS, easing: EASE_INK, ...PLAY_AS_CHOSEN },
					(finished) => {
						if (finished) {
							scheduleOnRN(finish);
						}
					}
				),
				PLAY_AS_CHOSEN.reduceMotion
			)
		);
	}, [r]);

	const radius = useDerivedValue(() => Math.max(1, reach * (r.get() + EDGE)));
	const positions = useDerivedValue(() => [0, r.get() / (r.get() + EDGE), 1]);

	return (
		<Canvas
			pointerEvents="none"
			style={{ height: h, left: 0, position: "absolute", top: 0, width: w }}
		>
			<Rect height={h} width={w} x={0} y={0}>
				<RadialGradient
					c={vec(w * ORIGIN.x, h * ORIGIN.y)}
					colors={["rgba(0,0,0,0)", "rgba(0,0,0,0)", cover]}
					flags={PREMUL}
					positions={positions}
					r={radius}
				/>
			</Rect>
		</Canvas>
	);
}
