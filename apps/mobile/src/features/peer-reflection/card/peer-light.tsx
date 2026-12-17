import {
	BlurMask,
	Canvas,
	Group,
	Image,
	LinearGradient,
	RadialGradient,
	Rect,
	RoundedRect,
	rect,
	rrect,
	useTexture,
	vec,
} from "@shopify/react-native-skia";
import { type SharedValue, useDerivedValue } from "react-native-reanimated";
import { clearOf } from "@/design/clear-of";
import type { PeersColors } from "../peers-colors";
import { CARD_LIGHT } from "../peers-look";

const I = CARD_LIGHT.inner;
const E = CARD_LIGHT.edge;
const BLEED = 70;

interface InnerProps {
	colors: PeersColors;
	h: number;
	lit: SharedValue<number>;
	radius: number;
	w: number;
}

export function PeerInnerLight({ w, h, radius, colors, lit }: InnerProps) {
	const c = vec(I.cx * w, I.cy * h);
	const [floor, mid] = colors.floor;
	return (
		<Canvas
			pointerEvents="none"
			style={{ height: h, left: 0, position: "absolute", top: 0, width: w }}
		>
			<Group clip={rrect(rect(0, 0, w, h), radius, radius)} opacity={lit}>
				<Rect height={h} width={w} x={0} y={0}>
					<RadialGradient
						c={c}
						colors={[floor, mid, clearOf(mid)]}
						origin={c}
						positions={[...I.positions]}
						r={I.ry * h}
						transform={[{ scaleX: (I.rx * w) / (I.ry * h) }]}
					/>
				</Rect>
			</Group>
		</Canvas>
	);
}

interface EdgeProps {
	breath: SharedValue<number>;
	colors: PeersColors;
	h: number;
	late: boolean;
	on: SharedValue<number>;
	w: number;
}

export function PeerEdgeGlow({ w, h, late, colors, on, breath }: EdgeProps) {
	const pillW = Math.max(0, w - E.inset * 2);
	const texW = pillW + BLEED * 2;
	const texH = E.height + BLEED * 2;
	const tex = useTexture(
		<RoundedRect
			height={E.height}
			r={E.height / 2}
			width={pillW}
			x={BLEED}
			y={BLEED}
		>
			<LinearGradient
				colors={colors.edge}
				end={vec(BLEED + pillW, 0)}
				start={vec(BLEED, 0)}
			/>
			<BlurMask blur={E.blur} style="normal" />
		</RoundedRect>,
		{ height: texH, width: texW },
		[pillW, colors.edge.join()]
	);
	const [lo, hi] = late ? E.lateA : E.dayA;
	const opacity = useDerivedValue(
		() => on.get() * (lo + (hi - lo) * breath.get())
	);
	const top = h + E.below - E.height - BLEED;
	return (
		<Canvas
			pointerEvents="none"
			style={{
				height: texH,
				left: E.inset - BLEED,
				position: "absolute",
				top,
				width: texW,
			}}
		>
			<Image
				fit="fill"
				height={texH}
				image={tex}
				opacity={opacity}
				width={texW}
				x={0}
				y={0}
			/>
		</Canvas>
	);
}
