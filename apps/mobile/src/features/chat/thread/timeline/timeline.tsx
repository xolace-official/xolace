import { KeyboardAwareLegendList } from "@legendapp/list/keyboard";
import type { LegendListRef } from "@legendapp/list/react-native";
import type { RefObject } from "react";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import type { TimelineRow } from "./rows";
import { useTimeReveal } from "./time-reveal";
import { type EditBlocked, TimelineItem } from "./timeline-item";
import { TypingBubble } from "./typing-bubble";
import { useLanding } from "./use-landing";

const ROW_ESTIMATE = 56;
/** A row added above or below what you're reading never moves it, scrolled up or not. */
const STAY_PUT = { anchor: "start", data: true } as const;

export function Timeline({
	bottom,
	composerGrowth,
	keyboardOffset,
	listRef,
	onEdit,
	onOlder,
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
	/** How much of the keyboard's height the composer gives back as it rises. */
	keyboardOffset: number;
	listRef: RefObject<LegendListRef | null>;
	onEdit?: EditBlocked;
	onOlder: () => void;
	otherName: string;
	rows: TimelineRow[];
	top: number;
}) {
	const { pan, reveal } = useTimeReveal();
	const reduced = useEffectiveReducedMotion();
	const settledPlace = useLanding(rows, () => {
		listRef.current?.scrollToEnd({ animated: !reduced });
	});
	return (
		<GestureDetector gesture={pan}>
			<View className="flex-1">
				<KeyboardAwareLegendList
					alignItemsAtEnd
					contentInsetAdjustmentBehavior="never"
					contentInsetEndAdjustment={composerGrowth}
					data={rows}
					estimatedItemSize={ROW_ESTIMATE}
					initialScrollAtEnd
					keyboardDismissMode="interactive"
					keyboardLiftBehavior="always"
					keyboardOffset={keyboardOffset}
					keyboardShouldPersistTaps="handled"
					keyExtractor={(row) => row.id}
					ListFooterComponent={
						<View style={{ paddingBottom: bottom }}>
							<TypingBubble name={otherName} />
						</View>
					}
					ListHeaderComponent={<View style={{ height: top }} />}
					maintainScrollAtEnd
					maintainVisibleContentPosition={STAY_PUT}
					onStartReached={onOlder}
					recycleItems={false}
					ref={listRef}
					renderItem={({ item }) => (
						<TimelineItem
							fresh={item.kind === "message" && item.place > settledPlace}
							onEdit={onEdit}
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
