import {
	BlurMask,
	Canvas,
	Circle,
	DashPathEffect,
	Path,
	RadialGradient,
	type SkPath,
	vec,
} from "@shopify/react-native-skia";
import { type SharedValue, useDerivedValue } from "react-native-reanimated";
import { type Burn, goldEnd, legBurning } from "./burn";
import type { KindlingColours } from "./kindling-colours";
import type { Trail } from "./trail-geometry";

const ROAD = {
	dash: { intervals: [7, 9], width: 2.6 },
	glow: { blur: 4, day: 0.38, dusk: 0.3, width: 13 },
	gold: 4.5,
	passedDash: 0.3,
	width: 22,
} as const;
const FIRE_GLOW_R = 120;
const GLOW_STOPS = [0, 0.54, 0.9];

export interface TendFade {
	leg: SharedValue<number>;
	t: SharedValue<number>;
}

interface Props {
	burns: SharedValue<Burn[]>;
	c: KindlingColours;
	fade: TendFade;
	fireGlow: SharedValue<number>;
	lit: readonly boolean[];
	march: SharedValue<number>;
	passed: readonly boolean[];
	time: SharedValue<number>;
	trail: Trail;
}

export function KindlingRoad({
	trail,
	lit,
	passed,
	march,
	fade,
	burns,
	time,
	fireGlow,
	c,
}: Props) {
	const [fx, fy] = trail.flame;
	return (
		<Canvas
			pointerEvents="none"
			style={{
				height: trail.drawH,
				left: 0,
				position: "absolute",
				top: 0,
				width: trail.width,
			}}
		>
			<Circle cx={fx} cy={fy} opacity={fireGlow} r={FIRE_GLOW_R}>
				<RadialGradient
					c={vec(fx, fy)}
					colors={c.glow}
					positions={GLOW_STOPS}
					r={FIRE_GLOW_R}
				/>
			</Circle>
			{trail.roads.map((road, j) => (
				<RoadLeg
					burns={burns}
					c={c}
					fade={fade}
					j={j}
					key={road.key}
					lit={lit[j] ?? false}
					march={march}
					passed={passed[j] ?? false}
					path={road.path}
					time={time}
					trail={trail}
				/>
			))}
		</Canvas>
	);
}

interface LegProps {
	burns: SharedValue<Burn[]>;
	c: KindlingColours;
	fade: TendFade;
	j: number;
	lit: boolean;
	march: SharedValue<number>;
	passed: boolean;
	path: SkPath;
	time: SharedValue<number>;
	trail: Trail;
}

const NO_GOLD = 0.001;

function RoadLeg({
	j,
	path,
	trail,
	lit,
	passed,
	march,
	fade,
	burns,
	time,
	c,
}: LegProps) {
	const glowOpacity = c.day ? ROAD.glow.day : ROAD.glow.dusk;
	const end = useDerivedValue(() =>
		goldEnd(trail, burns.get(), lit ? 1 : 0, j, time.get())
	);
	const gold = useDerivedValue(() => {
		if (end.get() <= NO_GOLD) {
			return 0;
		}
		return fade.leg.get() === j ? fade.t.get() : 1;
	});
	const glow = useDerivedValue(() => gold.get() * glowOpacity);
	const dashes = useDerivedValue(() => {
		if (lit && !legBurning(burns.get(), j, time.get())) {
			return fade.leg.get() === j ? 1 - fade.t.get() : 0;
		}
		return passed ? ROAD.passedDash : 1;
	});
	const phase = useDerivedValue(() => (passed ? 0 : march.get()));
	return (
		<>
			<Path
				color={c.road}
				path={path}
				strokeCap="round"
				strokeWidth={ROAD.width}
				style="stroke"
			/>
			<Path
				color={c.mark}
				opacity={dashes}
				path={path}
				strokeCap="round"
				strokeWidth={ROAD.dash.width}
				style="stroke"
			>
				<DashPathEffect intervals={[...ROAD.dash.intervals]} phase={phase} />
			</Path>
			<Path
				color={c.ember}
				end={end}
				opacity={glow}
				path={path}
				strokeCap="round"
				strokeWidth={ROAD.glow.width}
				style="stroke"
			>
				<BlurMask blur={ROAD.glow.blur} style="normal" />
			</Path>
			<Path
				color={c.ember}
				end={end}
				opacity={gold}
				path={path}
				strokeCap="round"
				strokeWidth={ROAD.gold}
				style="stroke"
			/>
		</>
	);
}
