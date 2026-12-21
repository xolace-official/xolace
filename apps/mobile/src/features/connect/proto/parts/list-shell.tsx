// PROTOTYPE (throwaway, #1275). The list every variant scrolls: Legend List (the decided list),
// rows reflowing when one jumps to the top, plus the shared empty and loading notes.
import type {
	LegendListRef,
	OnViewableItemsChanged,
} from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { router } from "expo-router";
import type { ReactElement, RefObject } from "react";
import {
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	View,
} from "react-native";
import { LinearTransition, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollViewMarker } from "react-native-screens/experimental";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { ListSkeleton } from "../../list/list-skeleton";
import type { ProtoChat } from "../proto-model";
import { actions } from "../use-proto-connect";
import { closeOpenRow } from "./swipe-row";

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;
/** D and E's extras: the unread-below pill reads what's on screen; pull-to-unread the drag. */
export interface ScrollHooks {
	listRef?: RefObject<LegendListRef | null>;
	onScroll?: (e: ScrollEvent) => void;
	onScrollBeginDrag?: (e: ScrollEvent) => void;
	onScrollEndDrag?: (e: ScrollEvent) => void;
	onViewableItemsChanged?: OnViewableItemsChanged<ProtoChat>;
}

/** The tab bar plus the prototype's pill, so the last row clears both. */
const BOTTOM = 150;

export function ProtoList({
	rows,
	renderRow,
	header,
	footer,
	top = 0,
	scroll = {},
}: {
	scroll?: ScrollHooks;
	rows: ProtoChat[];
	renderRow: (c: ProtoChat) => ReactElement;
	header?: ReactElement | null;
	footer?: ReactElement | null;
	top?: number;
}) {
	const reduced = useEffectiveReducedMotion();
	const insets = useSafeAreaInsets();
	return (
		<ScrollViewMarker scrollEdgeEffects={{ top: "soft" }} style={{ flex: 1 }}>
			<AnimatedLegendList
				alwaysBounceVertical
				contentContainerStyle={{
					paddingBottom: BOTTOM + insets.bottom,
					paddingTop: top,
				}}
				contentInsetAdjustmentBehavior="automatic"
				data={rows}
				estimatedItemSize={80}
				itemLayoutAnimation={
					reduced
						? undefined
						: LinearTransition.duration(240).reduceMotion(ReduceMotion.Never)
				}
				keyboardDismissMode="on-drag"
				keyExtractor={(c) => c.id}
				ListFooterComponent={footer ?? null}
				ListHeaderComponent={header ?? null}
				onScroll={scroll.onScroll}
				onScrollBeginDrag={(e) => {
					closeOpenRow();
					scroll.onScrollBeginDrag?.(e);
				}}
				onScrollEndDrag={scroll.onScrollEndDrag}
				onViewableItemsChanged={scroll.onViewableItemsChanged}
				ref={scroll.listRef}
				renderItem={({ item }) => renderRow(item)}
				scrollEventThrottle={16}
			/>
		</ScrollViewMarker>
	);
}

/** A row's tap: a request opens the request, anything else the thread prototype. */
export function openChat(c: ProtoChat) {
	if (c.status === "incoming") {
		actions.openRequest(c.id);
		return;
	}
	actions.markRead(c.id, true);
	router.push("/proto-thread?variant=blend");
}

export function EmptyNote({ title, body }: { title: string; body: string }) {
	return (
		<View className="items-center gap-2 px-10 py-16">
			<AppText center variant="headline">
				{title}
			</AppText>
			<AppText center color="muted" variant="callout">
				{body}
			</AppText>
			<GlassButton
				className="mt-3 h-11 items-center justify-center px-5"
				fill="accent"
				onPress={actions.openRoster}
			>
				<AppText color="accentForeground" variant="callout" weight="semibold">
					Find a Xolacer
				</AppText>
			</GlassButton>
		</View>
	);
}

export function Skeleton() {
	return (
		<View className="px-4">
			<ListSkeleton label="Loading your conversations" />
		</View>
	);
}
