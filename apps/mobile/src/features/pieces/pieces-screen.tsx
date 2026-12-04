import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { ThreadCard } from "./card/thread-card";
import { PIECES_COPY as C } from "./copy";
import { MakePill } from "./home/make-pill";
import { usePiecesScreen } from "./pieces-data";

/** Room under the last card for the floating tab bar. */
const TAB_BAR_ROOM = 140;

/** "Your pieces": the Make tab's root. Newest first, one still being made included. */
export function PiecesScreen() {
	const { pieces } = usePiecesScreen().state;
	const header = useHeaderOptions("large");
	const tail = useMiniPlayerInset();
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerStyle={{ paddingBottom: TAB_BAR_ROOM + tail }}
			contentInsetAdjustmentBehavior="automatic"
		>
			<Stack.Screen options={{ ...header, title: C.title }} />
			<View className="gap-2 px-4 pt-2">
				<MakePill />
				<AppText color="subtle" variant="footnote" weight="semibold">
					{C.onlyYou}
				</AppText>
				{pieces === undefined ? (
					<Loading>
						<ActivityIndicator className="py-8" />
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
			</View>
		</ScrollView>
	);
}
