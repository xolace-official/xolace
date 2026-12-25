import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import type { MessageRow } from "./rows";

const TAIL = { height: 17, overhang: 5, width: 12 };
const TAIL_PATH = "M0 0 V10 C0 14 3 17 12 17 C7 15 5 11 5 0 Z";

export function Bubble({ row }: { row: MessageRow }) {
	if (row.big) {
		return (
			<AppText className="text-[46px] leading-[54px]" variant="body">
				{row.text}
			</AppText>
		);
	}
	return (
		<View
			className={cn(
				"rounded-[19px] px-3.5 py-2",
				row.mine ? "bg-accent" : "bg-surface-secondary",
				(row.notSent || row.blocked) && "opacity-70"
			)}
			style={{ borderCurve: "continuous" }}
		>
			<AppText
				color={row.mine ? "accentForeground" : "foreground"}
				variant="body"
			>
				{row.text}
			</AppText>
			{row.last ? <Tail mine={row.mine} /> : null}
		</View>
	);
}

function Tail({ mine }: { mine: boolean }) {
	const color = useTokenColor(mine ? "accent" : "surface-secondary");
	const side = mine ? { right: -TAIL.overhang } : { left: -TAIL.overhang };
	return (
		<Svg
			height={TAIL.height}
			style={{
				...side,
				bottom: 0,
				position: "absolute",
				transform: [{ scaleX: mine ? 1 : -1 }],
			}}
			viewBox={`0 0 ${TAIL.width} ${TAIL.height}`}
			width={TAIL.width}
		>
			<Path d={TAIL_PATH} fill={color} />
		</Svg>
	);
}
