import { Stack } from "expo-router";
import { Platform, ScrollView, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyState } from "@/components/shared/empty-state";
import { SkeletonBreath } from "@/components/shared/skeleton";
import { COPY } from "@/features/explore/copy";
import { EXS, GRID } from "@/features/explore/explore-style";
import { FoldedEdge, useSmallBarFold } from "@/features/explore/folded-edge";
import { TileSkeleton, TopicTile } from "@/features/explore/topics/topic-tile";
import { useTopicsScreen } from "@/features/explore/topics/topics-data";
import { useHeaderOptions } from "@/lib/header-options";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";

const SKELETON_TILES = 4;
const IOS = Platform.OS === "ios";

export function TopicsScreen() {
	const { state } = useTopicsScreen();
	const header = useHeaderOptions("small");
	const insets = useSafeAreaInsets();
	const playerInset = useMiniPlayerInset();
	const { width } = useWindowDimensions();
	const tile = (width - GRID.gutter * 2 - GRID.gap) / 2;
	const fold = useSmallBarFold(insets.top);
	const { topics } = state;

	return (
		<>
			<Stack.Screen options={{ ...header, title: COPY.topics }} />
			<ScrollView
				className="bg-background"
				contentContainerClassName="flex-row flex-wrap"
				contentContainerStyle={{
					columnGap: GRID.gap,
					paddingBottom: EXS.bottom + playerInset,
					paddingHorizontal: GRID.gutter,
					paddingTop: GRID.top,
					rowGap: GRID.rowGap,
				}}
				contentInsetAdjustmentBehavior="automatic"
				onScroll={fold.onScroll}
				scrollEventThrottle={32}
			>
				{topics === undefined ? (
					<SkeletonBreath
						className="w-full flex-row flex-wrap"
						label={COPY.loading}
						style={{ columnGap: GRID.gap, rowGap: GRID.rowGap }}
					>
						{Array.from({ length: SKELETON_TILES }, (_, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: placeholder tiles: a fixed count that never reorders
							<TileSkeleton key={i} size={tile} />
						))}
					</SkeletonBreath>
				) : (
					topics.map((t) => <TopicTile key={t.slug} size={tile} tile={t} />)
				)}
				{topics?.length === 0 ? (
					<EmptyState
						art="sprout"
						className="w-full pt-16"
						title={COPY.empty}
					/>
				) : null}
			</ScrollView>
			{IOS ? <FoldedEdge barBottom={fold.barBottom} on={fold.folded} /> : null}
		</>
	);
}
