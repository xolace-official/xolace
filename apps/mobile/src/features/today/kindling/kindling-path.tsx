import {
	Canvas,
	DashPathEffect,
	Group,
	Path,
} from "@shopify/react-native-skia";
import type { SharedValue } from "react-native-reanimated";
import type { PathGeometry } from "./kindling-geometry";
import { PAD, PATH_H, STROKE } from "./kindling-model";
import { KindlingNode, type NodeColours } from "./kindling-node";
import { Stretch } from "./kindling-stretch";
import { Wisp } from "./kindling-wisp";

const SHIFT = [{ translateX: PAD }, { translateY: PAD }];

interface Props {
	beat: SharedValue<number>;
	clock: SharedValue<number>;
	colours: NodeColours;
	current: number;
	dash: string;
	done: readonly boolean[];
	geo: PathGeometry;
	justDone: number;
	low: boolean;
	width: number;
}

function nodeState(
	isDone: boolean | undefined,
	isCurrent: boolean
): "done" | "current" | "waiting" {
	if (isDone) {
		return "done";
	}
	return isCurrent ? "current" : "waiting";
}

export function KindlingPath({
	geo,
	width,
	done,
	current,
	justDone,
	beat,
	clock,
	dash,
	colours,
	low,
}: Props) {
	return (
		<Canvas
			pointerEvents="none"
			style={{
				height: PATH_H + PAD * 2,
				left: -PAD,
				position: "absolute",
				top: -PAD,
				width: width + PAD * 2,
			}}
		>
			<Group transform={SHIFT}>
				{geo.paths.map((p, j) => (
					<Path
						color={dash}
						// biome-ignore lint/suspicious/noArrayIndexKey: the path's segments are fixed, in order
						key={`d${j}`}
						opacity={STROKE.dash.opacity}
						path={p}
						strokeCap="round"
						strokeWidth={STROKE.dash.width}
						style="stroke"
					>
						<DashPathEffect intervals={[...STROKE.dash.intervals]} />
					</Path>
				))}
				{geo.paths.map((p, j) => (
					<Stretch
						beat={beat}
						clock={clock}
						drawing={j === justDone}
						ember={colours.ember}
						// biome-ignore lint/suspicious/noArrayIndexKey: the path's segments are fixed, in order; the state in the key remounts on purpose
						key={`s${j}:${done[j] ?? false}:${j === justDone}`}
						len={geo.tables[j]?.len ?? 1}
						lit={done[j] ?? false}
						low={low}
						path={p}
					/>
				))}
				{geo.nodes.map(([x, y], i) => {
					const state = nodeState(done[i], i === current);
					const popping = i === justDone;
					const arriving = justDone >= 0 && i === justDone + 1 && i === current;
					return (
						<KindlingNode
							arriving={arriving}
							beat={beat}
							c={colours}
							clock={clock}
							// biome-ignore lint/suspicious/noArrayIndexKey: the path's nodes are fixed, in order; the state in the key remounts on purpose
							key={`${i}:${state}:${popping}:${arriving}`}
							popping={popping}
							state={state}
							x={x}
							y={y}
						/>
					);
				})}
				{justDone >= 0 && justDone < geo.paths.length ? (
					<Wisp beat={beat} geo={geo} low={low} seg={justDone} />
				) : null}
			</Group>
		</Canvas>
	);
}
