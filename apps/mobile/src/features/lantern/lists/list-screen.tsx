import { LegendList } from "@legendapp/list/react-native";
import { Stack } from "expo-router";
import { ActivityIndicator } from "react-native";
import { EmptyState } from "@/components/shared/empty-state";
import { StoryCall } from "@/features/lantern/home/story-call";
import { LS } from "@/features/lantern/lantern-style";
import { EntryRow } from "@/features/lantern/lists/entry-row";
import { useList } from "@/features/lantern/lists/list-data";
import { RowsSkeleton } from "@/features/lantern/lists/rows-skeleton";
import { useHeaderOptions } from "@/lib/header-options";

const ROW_ESTIMATE = 106;
const LOAD_AHEAD = 0.5;

/** More on its way, or the call for stories under the Stories. */
function Footer() {
	const { state, actions } = useList();
	if (state.loadingMore) {
		return <ActivityIndicator className="py-6" />;
	}
	return state.storyCall && state.items && state.items.length > 0 ? (
		<StoryCall onWrite={actions.writeStory} />
	) : null;
}

/**
 * The list is the screen's first
 * descendant, so the native bar folds over it.
 */
export function ListScreen() {
	const { state, actions } = useList();
	const header = useHeaderOptions("small");
	return (
		<>
			<Stack.Screen options={{ ...header, title: state.title }} />
			<LegendList
				className="bg-background"
				contentContainerStyle={{ paddingBottom: LS.bottom, paddingTop: 4 }}
				contentInsetAdjustmentBehavior="automatic"
				data={state.items ?? []}
				estimatedItemSize={ROW_ESTIMATE}
				keyExtractor={(e) => e._id}
				ListEmptyComponent={
					state.items === undefined ? (
						<RowsSkeleton />
					) : (
						<EmptyState art="book" className="pt-16" {...state.empty} />
					)
				}
				ListFooterComponent={<Footer />}
				onEndReached={state.canLoadMore ? actions.loadMore : undefined}
				onEndReachedThreshold={LOAD_AHEAD}
				recycleItems
				renderItem={({ item }) => (
					<EntryRow actions={actions} entry={item} from={state.from} />
				)}
			/>
		</>
	);
}
