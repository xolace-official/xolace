import { View } from "react-native";
import Animated, {
	FadeInDown,
	type SharedValue,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { shortFade } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { COPY } from "../../copy";
import { Ticks } from "../../ticks";
import type { BlockedMessage } from "../composer/blocked-edit";
import { Bubble } from "./bubble";
import { Blocked, NotSent } from "./not-sent";
import { Clock, Waiting } from "./on-its-way";
import { PrivateCard } from "./private-card";
import type { MessageRow, TimelineRow } from "./rows";
import { TimeReveal } from "./time-reveal";

const RISE = FadeInDown.duration(200).reduceMotion(PLAY_AS_CHOSEN.reduceMotion);
const FADE = shortFade();

/** Puts a blocked message back in the composer. */
export type EditBlocked = (blocked: BlockedMessage) => void;

interface Props {
	/** It has just landed, so it rises in. */
	fresh: boolean;
	/** Absent while they can't send. */
	onEdit?: EditBlocked;
	otherName: string;
	reveal: SharedValue<number>;
}

export function TimelineItem({ row, ...rest }: Props & { row: TimelineRow }) {
	if (row.kind === "message") {
		return <Message row={row} {...rest} />;
	}
	if (row.kind !== "day" && row.kind !== "note") {
		return <PrivateCard row={row} />;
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

/** What a screen reader hears after the message: when, or what became of it. */
function fateOf({
	blocked,
	notSent,
	onItsWay,
	receipt,
	time,
}: MessageRow): string {
	if (blocked) {
		return COPY.blocked.spoken(blocked.reason);
	}
	if (notSent) {
		return COPY.notSent.spoken(notSent);
	}
	if (onItsWay) {
		return COPY.onItsWay[onItsWay];
	}
	return receipt ? `${time}, ${COPY.receipt[receipt]}` : time;
}

function Message({
	fresh,
	onEdit,
	otherName,
	reveal,
	row,
}: Props & { row: MessageRow }) {
	const reduced = useEffectiveReducedMotion();
	const enter = reduced ? FADE : RISE;
	const { blocked, text } = row;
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
							text,
							fateOf(row)
						)}
						accessible
						className="max-w-[78%]"
						testID={row.mine ? "message-mine" : "message-theirs"}
					>
						<Bubble row={row} />
						{row.onItsWay ? <Clock /> : null}
					</View>
					{row.receipt ? (
						<View className="mt-1 mr-1">
							<Ticks receipt={row.receipt} />
						</View>
					) : null}
					{row.onItsWay === "waiting" && row.last ? <Waiting /> : null}
					{row.notSent ? (
						<NotSent
							again={row.again}
							id={row.id}
							reason={row.notSent}
							text={text}
						/>
					) : null}
					{blocked ? (
						<Blocked
							onEdit={
								onEdit && (() => onEdit({ itemId: blocked.itemId, text }))
							}
							reason={blocked.reason}
						/>
					) : null}
				</View>
			</TimeReveal>
		</Animated.View>
	);
}
