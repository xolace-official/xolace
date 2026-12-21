// PROTOTYPE (throwaway, #1271). The decided list plumbing (#1259): Legend List's
// KeyboardAwareLegendList, not inverted, scrolling under the glass header, with the
// composer's height fed in as the end inset. Plus the iMessage drag-left time reveal and
// the "N new messages" pill.
import { KeyboardAwareLegendList } from "@legendapp/list/keyboard";
import type { Ref } from "react";
import { useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { Pressable, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	FadeIn,
	FadeOut,
	type SharedValue,
	withSpring,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import type { Row } from "../proto-model";
import { chromeOf } from "../use-proto-thread";
import { VARIANTS } from "../variants/variants";

const AT_END_PX = 80;
const REVEAL_MAX = 72;

// biome-ignore lint/suspicious/noExplicitAny: prototype; Legend List's ref type is internal.
type ListRef = Ref<any>;

export function ThreadList({
	rows,
	listRef,
	top,
	inset,
	onEnd,
}: {
	rows: Row[];
	listRef: ListRef;
	top: number;
	inset: SharedValue<number>;
	onEnd: () => void;
}) {
	const { variant, reveal, thread } = useProto();
	const kit = VARIANTS.find((v) => v.key === variant) ?? VARIANTS[0];
	const incoming = thread.state.items.filter(
		(i) => i.kind === "message" && !i.mine
	).length;
	const [atEnd, setAtEnd] = useState(true);
	const [seen, setSeen] = useState(incoming);
	const unseen = atEnd ? 0 : incoming - seen;
	const accentFg = useTokenColor("accent-foreground");

	const revealPan = usePanGesture({
		activeOffsetX: [-14, 1000],
		enabled: chromeOf(variant) === "imessage",
		failOffsetY: [-10, 10],
		onDeactivate: () => {
			reveal.set(
				withSpring(0, { dampingRatio: 0.85, duration: 300, ...PLAY_AS_CHOSEN })
			);
		},
		onUpdate: (e) => {
			reveal.set(Math.min(REVEAL_MAX, Math.max(0, -e.translationX * 0.8)));
		},
	});

	const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
		const { contentOffset, contentSize, layoutMeasurement, contentInset } =
			e.nativeEvent;
		const gap =
			contentSize.height +
			contentInset.bottom -
			layoutMeasurement.height -
			contentOffset.y;
		const end = gap < AT_END_PX;
		if (end !== atEnd) {
			setAtEnd(end);
			if (end) {
				setSeen(incoming);
			}
		}
	};

	return (
		<View className="flex-1">
			<GestureDetector gesture={revealPan}>
				<View className="flex-1">
					<KeyboardAwareLegendList
						alignItemsAtEnd
						contentInsetAdjustmentBehavior="never"
						contentInsetEndAdjustment={inset}
						data={rows}
						estimatedItemSize={56}
						initialScrollAtEnd
						key={variant}
						keyboardDismissMode="interactive"
						keyboardLiftBehavior="always"
						keyExtractor={(r) => r.id}
						ListFooterComponent={
							thread.state.typing ? (
								<Animated.View
									className="mt-2 ml-4 self-start rounded-[18px] bg-surface-secondary px-4 py-2.5"
									entering={FadeIn}
									exiting={FadeOut}
								>
									<AppText color="muted" variant="callout">
										{COUNTERPART.name} is typing…
									</AppText>
								</Animated.View>
							) : null
						}
						ListHeaderComponent={<View style={{ height: top + 8 }} />}
						maintainScrollAtEnd
						maintainVisibleContentPosition
						onScroll={onScroll}
						recycleItems={false}
						ref={listRef}
						renderItem={({ item }) => <kit.Row row={item} />}
						scrollEventThrottle={32}
					/>
				</View>
			</GestureDetector>
			{unseen > 0 ? (
				<Animated.View
					className="absolute self-center"
					entering={FadeIn}
					exiting={FadeOut}
					style={{ bottom: 96 }}
				>
					<Pressable
						className="flex-row items-center gap-1.5 rounded-full bg-accent px-3.5 py-2 shadow-card"
						onPress={onEnd}
					>
						<Icon
							color={accentFg}
							name={{ android: "arrow_downward", ios: "arrow.down" }}
							size={13}
							weight="bold"
						/>
						<AppText
							color="accentForeground"
							variant="caption"
							weight="semibold"
						>
							{unseen === 1 ? "1 new message" : `${unseen} new messages`}
						</AppText>
					</Pressable>
				</Animated.View>
			) : null}
		</View>
	);
}
