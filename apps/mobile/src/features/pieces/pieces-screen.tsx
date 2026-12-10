import { Stack } from "expo-router";
import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { PieceSkeleton } from "./card/piece-skeleton";
import { ThreadCard } from "./card/thread-card";
import { PIECES_COPY as C } from "./copy";
import { MakePill } from "./home/make-pill";
import { usePiecesScreen } from "./pieces-data";
import { useNearEnd } from "./use-near-end";

/** Room under the last card for the floating tab bar. */
const TAB_BAR_ROOM = 140;

/**
 * "Your pieces": the Make tab's root. Newest first, one still being made
 * included, with older pieces asked for as the end nears.
 */
export function PiecesScreen() {
	const { actions, state } = usePiecesScreen();
	const { pieces } = state;
	const header = useHeaderOptions("large");
	const tail = useMiniPlayerInset();
	const nearEnd = useNearEnd(state.canLoadMore ? actions.loadMore : undefined);
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerStyle={{ paddingBottom: TAB_BAR_ROOM + tail }}
			contentInsetAdjustmentBehavior="automatic"
			{...nearEnd}
		>
			<Stack.Screen options={{ ...header, title: C.title }} />
			<View className="gap-2 px-4 pt-2">
				<MakePill />
				<AppText color="subtle" variant="footnote" weight="semibold">
					{C.onlyYou}
				</AppText>
				{pieces === undefined ? (
					<Loading>
						<PieceSkeleton />
					</Loading>
				) : null}
				{pieces?.length === 0 ? (
					<AppText className="py-6" color="muted" variant="body">
						{C.none}
					</AppText>
				) : null}
				{pieces?.map((p) => (
					<ThreadCard key={p._id} piece={p} />
				))}
				{state.loadingMore ? (
					<PieceSkeleton count={1} testID="pieces-loading-more" />
				) : null}
			</View>
		</ScrollView>
	);
}
