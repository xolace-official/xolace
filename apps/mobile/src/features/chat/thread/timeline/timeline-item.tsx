import { View, type ViewInstance } from "react-native";
import Animated, {
	FadeInDown,
	type SharedValue,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { shortFade } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";
import { COPY } from "../../copy";
import type { TimelineItem as TimelineItemData } from "../../item-text";
import { serverTime } from "../../server-clock";
import { HoldTarget } from "../menu/hold-target";
import { type Action, offersOf } from "../menu/offers";
import { openMenuOver } from "../menu/open-menu";
import { ACTIONS } from "../menu/panel";
import type { Hold } from "../menu/use-message-menu";
import type { Marked } from "../use-jump";
import { AnnouncementItem } from "./announcement-item";
import { Bubble } from "./bubble";
import { type EditOne, Fate, fateOf } from "./fate";
import { Light } from "./light";
import { Clock } from "./on-its-way";
import { PrivateCard } from "./private-card";
import { Quoted } from "./quoted";
import { Reactions } from "./reactions";
import type { MessageRow, TimelineRow } from "./rows";
import { SwipeToReply } from "./swipe-to-reply";
import { TimeReveal } from "./time-reveal";

/** For a screen reader, which can't hold and slide: it opens the menu. */
const REACT = { label: COPY.menu.react, name: "react" };
const RISE = FadeInDown.duration(200).reduceMotion(PLAY_AS_CHOSEN.reduceMotion);
const FADE = shortFade();

export type ReplyTo = (itemId: TimelineItemData["itemId"]) => void;

interface Props {
	canReact: boolean;
	/** The message that is being asked for. */
	finding?: TimelineItemData["itemId"];
	/** It has just landed, so it rises in. */
	fresh: boolean;
	goTo: (itemId: TimelineItemData["itemId"]) => void;
	hold: Hold;
	/** The message they have just gone to. */
	marked?: Marked;
	/** This phone's time, to the minute. */
	now: number;
	onAct: (action: Action, row: MessageRow) => void;
	/** Absent while they can't send. */
	onEdit?: EditOne;
	/** Absent while they can't send. */
	onReply?: ReplyTo;
	otherName: string;
	reveal: SharedValue<number>;
}

export function TimelineItem({ row, ...rest }: Props & { row: TimelineRow }) {
	if (row.kind === "message") {
		return row.announcement ? (
			<AnnouncementItem
				announcement={row.announcement}
				canReact={rest.canReact}
				hold={rest.hold}
				onAct={rest.onAct}
				row={row}
			/>
		) : (
			<Message row={row} {...rest} />
		);
	}
	if (row.kind !== "day" && row.kind !== "note") {
		return <PrivateCard otherName={rest.otherName} row={row} />;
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
	canReact,
	finding,
	fresh,
	goTo,
	hold,
	marked,
	now,
	onAct,
	onEdit,
	onReply,
	otherName,
	reveal,
	row,
}: Props & { row: MessageRow }) {
	const reduced = useEffectiveReducedMotion();
	const enter = reduced ? FADE : RISE;
	const { canReply, itemId, quote, text } = row;
	const reply =
		onReply && canReply && itemId ? () => onReply(itemId) : undefined;
	const lit = marked && marked.itemId === itemId ? marked.id : undefined;
	const bubble = useScreenReaderFocus<ViewInstance>(lit ?? false);
	const can = { react: canReact, send: onReply !== undefined };
	const offers = offersOf(row, can, serverTime(now));
	const openMenu = () => openMenuOver(bubble.current, row, can, hold);
	return (
		<Animated.View entering={fresh ? enter : undefined}>
			<SwipeToReply onReply={reply}>
				<TimeReveal mine={row.mine} reveal={reveal} time={row.time}>
					<View
						className={cn(
							"px-gutter",
							row.first || quote ? "mt-2" : "mt-[3px]",
							row.mine ? "items-end" : "items-start"
						)}
					>
						{quote ? (
							<Quoted
								finding={finding !== undefined && finding === quote.itemId}
								goTo={goTo}
								quote={quote}
							/>
						) : null}
						<HoldTarget
							enabled={offers.actions.length > 0}
							onHold={openMenu}
							pointer={hold.pointer}
						>
							<View
								accessibilityActions={[
									...(offers.reacts ? [REACT] : []),
									...offers.actions.map((name) => ({
										label: ACTIONS[name].label,
										name,
									})),
								]}
								accessibilityLabel={[
									COPY.spoken(row.mine ? null : otherName, text, fateOf(row)),
									...(row.reactions ?? []).map(({ emoji, mine }) =>
										COPY.reacted(mine ? null : otherName, emoji)
									),
								].join(". ")}
								accessible
								className={cn("max-w-[78%]", row.reactions?.length && "mt-3.5")}
								onAccessibilityAction={({ nativeEvent: { actionName } }) => {
									const action = offers.actions.find(
										(name) => name === actionName
									);
									if (action) {
										onAct(action, row);
									} else if (actionName === REACT.name) {
										openMenu();
									}
								}}
								ref={bubble}
								testID={row.mine ? "message-mine" : "message-theirs"}
							>
								<Bubble row={row} />
								{lit === undefined ? null : <Light key={lit} mine={row.mine} />}
								{row.onItsWay ? <Clock /> : null}
								<Reactions row={row} />
							</View>
						</HoldTarget>
						<Fate
							onEdit={onEdit}
							row={row}
							stillEditable={offers.actions.includes("edit")}
						/>
					</View>
				</TimeReveal>
			</SwipeToReply>
		</Animated.View>
	);
}
