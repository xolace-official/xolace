import { type ReactNode, useRef } from "react";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import type { PairRowView } from "./chats-model";
import type { RowActions } from "./row-actions";

const ARCHIVE = { android: "archive", ios: "archivebox" } as const;
const UNARCHIVE = { android: "unarchive", ios: "tray.and.arrow.up" } as const;
const ACTION_WIDTH = 88;

/** The list's one open row: opening another, or scrolling, slides it shut. */
export interface OpenRow {
	closeOpen: () => void;
	opened: (row: SwipeableMethods) => void;
}

export function useOpenRow(): OpenRow {
	const open = useRef<SwipeableMethods | null>(null);
	return {
		closeOpen: () => {
			open.current?.close();
			open.current = null;
		},
		opened: (row) => {
			if (open.current !== row) {
				open.current?.close();
			}
			open.current = row;
		},
	};
}

/**
 * A swipe reveals Archive and a tap on it archives, so a swipe that was meant as a scroll
 * never archives anything.
 */
export function SwipeArchive({
	row,
	actions,
	openRow,
	children,
}: {
	row: PairRowView;
	actions: RowActions;
	openRow: OpenRow;
	children: ReactNode;
}) {
	const swipeable = useRef<SwipeableMethods | null>(null);

	// One call per tap: a second tap while the first is in flight does nothing. A row that
	// survives it (a failure, or activity keeping it listed) slides shut.
	const committed = useRef<boolean>(false);
	const commit = () => {
		if (committed.current) {
			return;
		}
		committed.current = true;
		playSoftPress();
		actions
			.toggleArchive(row, { haptic: false })
			.catch(() => false)
			.finally(() => {
				committed.current = false;
				swipeable.current?.close();
			});
	};

	return (
		<ReanimatedSwipeable
			dragOffsetFromLeft={Number.MAX_SAFE_INTEGER}
			friction={2}
			onSwipeableWillOpen={() => {
				if (swipeable.current) {
					openRow.opened(swipeable.current);
				}
			}}
			overshootRight={false}
			ref={swipeable}
			renderRightActions={(_progress, translation) => (
				<ArchiveAction
					archived={row.menu.archived}
					onPress={commit}
					translation={translation}
				/>
			)}
			rightThreshold={ACTION_WIDTH / 2}
		>
			{children}
		</ReanimatedSwipeable>
	);
}

/**
 * Rides the row's trailing edge: at rest it sits past the swipeable's clipped bounds, so a
 * row that shrinks on press or lifts into the context menu uncovers nothing behind it.
 */
function ArchiveAction({
	archived,
	onPress,
	translation,
}: {
	archived: boolean;
	onPress: () => void;
	translation: SharedValue<number>;
}) {
	const ink = useTokenColor("accent-foreground");
	const follow = useAnimatedStyle(() => ({
		transform: [
			{
				translateX: Math.min(
					ACTION_WIDTH,
					Math.max(0, ACTION_WIDTH + translation.get())
				),
			},
		],
	}));
	return (
		<Animated.View
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
			style={follow}
		>
			<PressScale
				className="h-full items-center justify-center gap-1 bg-accent"
				onPress={onPress}
				style={{ width: ACTION_WIDTH }}
			>
				<Icon color={ink} name={archived ? UNARCHIVE : ARCHIVE} size={20} />
				<AppText color="accentForeground" variant="caption" weight="semibold">
					{archived ? COPY.menu.unarchive : COPY.menu.archive}
				</AppText>
			</PressScale>
		</Animated.View>
	);
}
