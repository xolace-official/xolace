import { View, type ViewInstance } from "react-native";
import Animated, {
	FadeInDown,
	type SharedValue,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { shortFade } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { playAffirmativePress } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";
import { COPY } from "../../copy";
import type { TimelineItem as TimelineItemData } from "../../item-text";
import type { BlockedMessage } from "../../outbox/drafts";
import { Ticks } from "../../ticks";
import { HoldTarget } from "../menu/hold-target";
import { type Action, offersOf } from "../menu/offers";
import { ACTIONS } from "../menu/panel";
import type { Hold } from "../menu/use-message-menu";
import type { Marked } from "../use-jump";
import { Bubble } from "./bubble";
import { Light } from "./light";
import { Blocked, NotSent } from "./not-sent";
import { Clock, Waiting } from "./on-its-way";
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

/** Puts a blocked message back in the composer. */
export type EditBlocked = (blocked: BlockedMessage) => void;

export type ReplyTo = (itemId: TimelineItemData["itemId"]) => void;

interface Props {
	/** The message that is being asked for. */
	finding?: TimelineItemData["itemId"];
	/** It has just landed, so it rises in. */
	fresh: boolean;
	goTo: (itemId: TimelineItemData["itemId"]) => void;
	hold: Hold;
	/** The message they have just gone to. */
	marked?: Marked;
	onAct: (action: Action, row: MessageRow) => void;
	/** Absent while they can't send. */
	onEdit?: EditBlocked;
	/** Absent while they can't send. */
	onReply?: ReplyTo;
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
	finding,
	fresh,
	goTo,
	hold,
	marked,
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
	const bubble = useScreenReaderFocus<ViewInstance>(lit !== undefined);
	const offers = offersOf(row, onReply !== undefined);
	const openMenu = () =>
		bubble.current?.measureInWindow((x, y, width, height) => {
			playAffirmativePress();
			hold.open({ frame: { height, width, x, y }, id: row.id, offers });
		});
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
						<Fate onEdit={onEdit} row={row} />
					</View>
				</TimeReveal>
			</SwipeToReply>
		</Animated.View>
	);
}

/** Under the bubble: what became of it, and what they can do about that. */
function Fate({ onEdit, row }: Pick<Props, "onEdit"> & { row: MessageRow }) {
	const { blocked, text } = row;
	return (
		<>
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
					onEdit={onEdit && (() => onEdit({ itemId: blocked.itemId, text }))}
					reason={blocked.reason}
				/>
			) : null}
		</>
	);
}
