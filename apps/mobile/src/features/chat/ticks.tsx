import Svg, { Path } from "react-native-svg";
import { useTokenColor } from "@/lib/use-token-color";
import type { Receipt } from "./receipts";

const TICK = "M1.5 6.8 L4.6 9.8 L10.5 2.6";
const HEIGHT = 12;
const WIDTH = { read: 17, sent: 12 };
/** How far the second tick stands from the first. */
const APART = 5;

/** One muted tick for sent, two accent ones for read. What they are under speaks them. */
export function Ticks({ receipt }: { receipt: Receipt }) {
	const color = useTokenColor(receipt === "read" ? "accent" : "muted");
	const width = WIDTH[receipt];
	const stroke = {
		d: TICK,
		fill: "none",
		stroke: color,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		strokeWidth: 1.7,
	} as const;
	return (
		<Svg
			height={HEIGHT}
			testID={`ticks-${receipt}`}
			viewBox={`0 0 ${width} ${HEIGHT}`}
			width={width}
		>
			<Path {...stroke} />
			{receipt === "read" ? (
				<Path {...stroke} transform={`translate(${APART} 0)`} />
			) : null}
		</Svg>
	);
}
