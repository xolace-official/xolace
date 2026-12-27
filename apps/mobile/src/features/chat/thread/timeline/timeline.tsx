import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { COPY } from "../../copy";
import type { TimelineItem as TimelineItemData } from "../../item-text";
import type { Action } from "../menu/offers";
import type { Hold } from "../menu/use-message-menu";
import { useThreadScreen } from "../thread-data";
import type { EditOne } from "./fate";
import { KeyboardList } from "./keyboard-list";
import type { MessageRow, TimelineRow } from "./rows";
import { useTimeReveal } from "./time-reveal";
import { type ReplyTo, TimelineItem } from "./timeline-item";
import { TypingBubble } from "./typing-bubble";
import { useLanding } from "./use-landing";

const ROW_ESTIMATE = 56;
/** Between the header and a message they went to, for some of what came before it. */
const ROOM_ABOVE = 48;
/** A row added above or below what you're reading never moves it, scrolled up or not. */
const STAY_PUT = { anchor: "start", data: true } as const;

export function Timeline({
	bottom,
	composerGrowth,
	hold,
	keyboardOffset,
	onAct,
	onEdit,
	onReply,
	otherName,
	rows,
	top,
}: {
	/**
	 * What the composer covers with one line in it. It is part of the content, because an inset
	 * reaches the list too late for its first scroll, which then stops under the composer.
	 */
	bottom: number;
	/** What the composer covers on top of that as its text wraps. */
	composerGrowth: SharedValue<number>;
	/** Opens a message's menu. */
	hold: Hold;
	/** How much of the keyboard's height the composer gives back as it rises. */
	keyboardOffset: number;
	onAct: (action: Action, row: MessageRow) => void;
	onEdit?: EditOne;
	onReply?: ReplyTo;
	otherName: string;
	rows: TimelineRow[];
	top: number;
}) {
	const { pan, reveal } = useTimeReveal();
	const {
		// By name: `ref={actions.setList}` would make all of `actions` a ref to React Compiler.
		actions: { goTo: goToItem, loadNewer, loadOlder, setList },
		state: { cutShort, finding, list, marked, minute, part },
	} = useThreadScreen();
	const reduced = useEffectiveReducedMotion();
	const settledPlace = useLanding(rows, part.away, () => {
		list?.scrollToEnd({ animated: !reduced });
	});
	const spotOf = (itemId?: TimelineItemData["itemId"]) => {
		const index = rows.findIndex(
			(row) => row.kind === "message" && itemId && row.itemId === itemId
		);
		return index < 0
			? undefined
			: { index, viewOffset: top + ROOM_ABOVE, viewPosition: 0 };
	};
	const goTo = (itemId: TimelineItemData["itemId"]) => {
		const spot = spotOf(itemId);
		if (spot) {
			list?.scrollToIndex({ ...spot, animated: !reduced });
		}
		goToItem(itemId);
	};
	const start = spotOf(part.startAt);
	return (
		<GestureDetector gesture={pan}>
			<View className="flex-1">
				<KeyboardList
					alignItemsAtEnd
					composerGrowth={composerGrowth}
					contentInsetAdjustmentBehavior="never"
					data={rows}
					estimatedItemSize={ROW_ESTIMATE}
					extraData={[finding, marked, minute]}
					initialScrollAtEnd={!start}
					initialScrollIndex={start}
					key={part.id}
					keyboardDismissMode="interactive"
					keyboardLiftBehavior="always"
					keyboardOffset={keyboardOffset}
					keyboardShouldPersistTaps="handled"
					keyExtractor={(row) => row.id}
					ListFooterComponent={
						<View style={{ paddingBottom: bottom }}>
							{part.away ? null : <TypingBubble name={otherName} />}
						</View>
					}
					ListHeaderComponent={
						<View style={{ paddingTop: top }}>
							{cutShort ? (
								<AppText
									center
									className="px-gutter py-3"
									color="muted"
									variant="footnote"
								>
									{COPY.earlier}
								</AppText>
							) : null}
						</View>
					}
					maintainScrollAtEnd={!part.away}
					maintainVisibleContentPosition={STAY_PUT}
					onEndReached={loadNewer}
					onStartReached={loadOlder}
					recycleItems={false}
					ref={setList}
					renderItem={({ item }) => (
						<TimelineItem
							finding={finding}
							fresh={item.kind === "message" && item.place > settledPlace}
							goTo={goTo}
							hold={hold}
							marked={marked}
							now={minute}
							onAct={onAct}
							onEdit={onEdit}
							onReply={onReply}
							otherName={otherName}
							reveal={reveal}
							row={item}
						/>
					)}
				/>
			</View>
		</GestureDetector>
	);
}
