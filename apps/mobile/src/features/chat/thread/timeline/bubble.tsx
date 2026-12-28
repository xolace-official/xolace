import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { RemovedIcon } from "../../removed-icon";
import { AnnouncementCard } from "./announcement-card";
import type { MessageRow } from "./rows";

const TAIL = { height: 17, overhang: 5, width: 12 };
const TAIL_PATH = "M0 0 V10 C0 14 3 17 12 17 C7 15 5 11 5 0 Z";

export function Bubble({ row }: { row: MessageRow }) {
	if (row.announcement) {
		return <AnnouncementCard announcement={row.announcement} time={row.time} />;
	}
	if (row.big) {
		return (
			<AppText className="text-[46px] leading-[54px]" variant="body">
				{row.text}
			</AppText>
		);
	}
	if (row.removed) {
		return <Removed removed={row.removed}>{row.text}</Removed>;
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

/**
 * Nobody's words any more, so nothing like a message: an outline with no fill or tail, the same on
 * both sides. Not `muted`, which is under 4.5:1 on the page in half of the themes.
 */
function Removed({
	children,
	removed,
}: {
	children: string;
	removed: NonNullable<MessageRow["removed"]>;
}) {
	return (
		<View
			className="flex-row items-center gap-1.5 rounded-[17px] border border-foreground/20 px-3 py-1.5"
			style={{ borderCurve: "continuous" }}
		>
			<RemovedIcon kind={removed} size={13} />
			<AppText className="shrink text-foreground/75" italic variant="callout">
				{children}
			</AppText>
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
