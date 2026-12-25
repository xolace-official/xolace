import { View } from "react-native";
import Animated, {
	FadeIn,
	FadeInDown,
	type SharedValue,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { COPY } from "../../copy";
import { Bubble } from "./bubble";
import { NotSent } from "./not-sent";
import type { MessageRow, TimelineRow } from "./rows";
import { TimeReveal } from "./time-reveal";

const RISE = FadeInDown.duration(200).reduceMotion(PLAY_AS_CHOSEN.reduceMotion);
const FADE = FadeIn.duration(REDUCED_FADE_MS).reduceMotion(
	PLAY_AS_CHOSEN.reduceMotion
);

interface Props {
	/** It has just landed, so it rises in. */
	fresh: boolean;
	otherName: string;
	reveal: SharedValue<number>;
}

export function TimelineItem({ row, ...rest }: Props & { row: TimelineRow }) {
	if (row.kind === "message") {
		return <Message row={row} {...rest} />;
	}
	return (
		<AppText
			center
			className="mt-4 mb-1 px-10 text-[11px]"
			color="muted"
			variant="caption"
			weight={row.kind === "day" ? "semibold" : "regular"}
		>
			{row.kind === "day" ? row.label : row.text}
		</AppText>
	);
}

function Message({
	fresh,
	otherName,
	reveal,
	row,
}: Props & { row: MessageRow }) {
	const reduced = useEffectiveReducedMotion();
	const enter = reduced ? FADE : RISE;
	return (
		<Animated.View entering={fresh ? enter : undefined}>
			<TimeReveal mine={row.mine} reveal={reveal} time={row.time}>
				<View
					className={cn(
						"px-gutter",
						row.first ? "mt-2" : "mt-[3px]",
						row.mine ? "items-end" : "items-start"
					)}
				>
					<View
						accessibilityLabel={COPY.spoken(
							row.mine ? null : otherName,
							row.text,
							row.notSent ? COPY.notSent.spoken(row.notSent) : row.time
						)}
						accessible
						className="max-w-[78%]"
						testID={row.mine ? "message-mine" : "message-theirs"}
					>
						<Bubble row={row} />
					</View>
					{row.notSent ? (
						<NotSent id={row.id} reason={row.notSent} text={row.text} />
					) : null}
				</View>
			</TimeReveal>
		</Animated.View>
	);
}
