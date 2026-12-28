import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useTokenColor } from "@/lib/use-token-color";

/** What the face in the middle leaves for the ring, on each side. */
const GAP = 2;
const STROKE = 3;

export const ringAround = (face: number) => face + 2 * (GAP + STROKE);

/** Empties around a face as a request's time goes, from the top. Its words are beside it. */
export function WaitRing({
	children,
	face,
	left,
}: {
	children: ReactNode;
	face: number;
	/** From 1 down to 0. */
	left: number;
}) {
	const accent = useTokenColor("accent");
	const track = useTokenColor("separator");
	const size = ringAround(face);
	const radius = (size - STROKE) / 2;
	const round = 2 * Math.PI * radius;
	const circle = {
		cx: size / 2,
		cy: size / 2,
		fill: "none",
		r: radius,
		strokeWidth: STROKE,
	};
	return (
		<View
			className="items-center justify-center"
			style={{ height: size, width: size }}
		>
			<Svg
				height={size}
				style={[StyleSheet.absoluteFill, { transform: [{ rotate: "-90deg" }] }]}
				width={size}
			>
				<Circle {...circle} stroke={track} />
				<Circle
					{...circle}
					stroke={accent}
					strokeDasharray={[round * left, round]}
					strokeLinecap={left > 0 ? "round" : "butt"}
				/>
			</Svg>
			{children}
		</View>
	);
}
