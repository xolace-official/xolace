import {
	Canvas,
	Circle,
	Group,
	RadialGradient,
	vec,
} from "@shopify/react-native-skia";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
	useDerivedValue,
} from "react-native-reanimated";
import { REDUCED_FADE_MS } from "@/design/springs";
import { clamp01 } from "../arrival/arrival-time";
import { type PeersColors, withAlpha } from "../peers-colors";
import { EASE } from "../peers-ease";
import { DRAW, T, TIMING, YOU } from "../peers-look";
import { loadBreath } from "./mark-geo";

const SIZE = 84;
const C = SIZE / 2;
const NONE_HALO = { alpha: 0.8, scale: 1.35 } as const;
const BREATH_LOW = 0.82;
const LD_DELAY = 200;
const HALO_CORE = 0.7;
const HIGHLIGHT = { r: 1.4, x: 0.2, y: 0.28 } as const;

interface Props {
	arrive: SharedValue<number>;
	breath: SharedValue<number>;
	colors: PeersColors;
	ink3: string;
	ld: SharedValue<number>;
	loading: boolean;
	none: boolean;
	ox: number;
	oy: number;
	reduced: boolean;
}

export function YouStar({
	ox,
	oy,
	none,
	loading,
	reduced,
	colors,
	ink3,
	arrive,
	ld,
	breath,
}: Props) {
	const [lightC, midC, edgeC] = colors.ember;
	const since = (ms: number) => {
		"worklet";
		if (loading) {
			return 0;
		}
		const e = arrive.get() - T.first;
		if (e <= 0) {
			return 0;
		}
		return reduced ? clamp01(e / REDUCED_FADE_MS) : EASE.css(clamp01(e / ms));
	};
	const morph = useDerivedValue(() => since(TIMING.morph));
	const halo = useDerivedValue(() => since(TIMING.halo));
	const haloA = useDerivedValue(
		() => halo.get() * (none ? NONE_HALO.alpha : DRAW.haloA)
	);
	const haloT = useDerivedValue(() => [
		{ scale: 1 + ((none ? NONE_HALO.scale : 1) - 1) * halo.get() },
	]);
	const r = useDerivedValue(
		() => DRAW.ring + (DRAW.youCore - DRAW.ring) * morph.get()
	);
	const ringA = useDerivedValue(
		() =>
			DRAW.ringA *
			(1 - morph.get()) *
			(loading ? loadBreath(ld.get(), LD_DELAY) : 1)
	);
	const breathe = useAnimatedStyle(() => ({
		opacity:
			reduced || loading ? 1 : BREATH_LOW + (1 - BREATH_LOW) * breath.get(),
	}));
	const cr = DRAW.youCore;

	return (
		<Animated.View
			className="absolute"
			pointerEvents="none"
			style={[
				{
					height: SIZE,
					left: ox + YOU.x - C,
					top: oy + YOU.y - C,
					width: SIZE,
				},
				breathe,
			]}
		>
			<Canvas style={{ height: SIZE, width: SIZE }}>
				<Group opacity={haloA} origin={vec(C, C)} transform={haloT}>
					<Circle cx={C} cy={C} r={DRAW.youHalo}>
						<RadialGradient
							c={vec(C, C)}
							colors={[withAlpha(midC, HALO_CORE), withAlpha(midC, 0)]}
							r={DRAW.youHalo}
						/>
					</Circle>
				</Group>
				<Circle cx={C} cy={C} opacity={morph} r={r}>
					<RadialGradient
						c={vec(C - HIGHLIGHT.x * cr, C - HIGHLIGHT.y * cr)}
						colors={[lightC, midC, edgeC]}
						positions={[0, 0.5, 1]}
						r={HIGHLIGHT.r * cr}
					/>
				</Circle>
				<Circle
					color={ink3}
					cx={C}
					cy={C}
					opacity={ringA}
					r={r}
					strokeWidth={DRAW.ringW}
					style="stroke"
				/>
			</Canvas>
		</Animated.View>
	);
}
