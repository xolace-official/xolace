import { Stack } from "expo-router";
import { ActivityIndicator, FlatList, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { Image } from "@/components/shared/styled";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import type { ChatRow } from "../chat-model";
import { COPY } from "../copy";
import { Holding } from "../holding";
import { Ticks } from "../ticks";
import { useChatListScreen } from "./chat-list-data";

/** The tracer's plain list; variant D's replaces it (#1305). */
export function ChatListScreen() {
	const { state, actions } = useChatListScreen();
	if (state.phase === "holding") {
		return <Holding onHelp={actions.openHelp} />;
	}
	if (state.phase === "loading") {
		return (
			<View className="flex-1 justify-center bg-background">
				<Loading>
					<ActivityIndicator accessibilityLabel={COPY.loading} />
				</Loading>
			</View>
		);
	}
	return <Chats rows={state.rows} title={state.title} />;
}

/** The title says when Xolace can't be reached, in place of the app's banner. */
function Chats({ rows, title }: { rows: ChatRow[]; title: string }) {
	const { actions } = useChatListScreen();
	useClaimOfflineMessage();
	return (
		<>
			<Stack.Screen options={{ title }} />
			<FlatList
				className="flex-1 bg-background"
				contentInsetAdjustmentBehavior="automatic"
				data={rows}
				keyExtractor={(row) => row.id}
				ListEmptyComponent={
					<EmptyState
						body={COPY.empty.body}
						className="pt-24"
						title={COPY.empty.title}
					/>
				}
				renderItem={({ item }) => (
					<Row onPress={() => actions.open(item.id)} row={item} />
				)}
			/>
		</>
	);
}

function Row({ row, onPress }: { row: ChatRow; onPress: () => void }) {
	const said = row.typing ? COPY.typing : row.preview;
	const receipt = row.typing ? undefined : row.receipt;
	return (
		<PressScale
			accessibilityLabel={[
				row.name,
				row.unread?.spoken,
				said,
				receipt && COPY.receipt[receipt],
			]
				.filter(Boolean)
				.join(". ")}
			accessibilityRole="button"
			className="flex-row items-center gap-3 px-gutter py-3"
			onPress={onPress}
			testID="chat-row"
		>
			<View className="size-13 overflow-hidden rounded-full bg-surface-secondary">
				<Image className="size-full" source={row.avatarUrl} />
			</View>
			<View className="flex-1 gap-0.5">
				<AppText numberOfLines={1} variant="body" weight="semibold">
					{row.name}
				</AppText>
				<View className="flex-row items-center gap-1.5">
					{receipt ? <Ticks receipt={receipt} /> : null}
					<AppText
						className="flex-1"
						color={row.typing ? "accentInk" : "muted"}
						numberOfLines={1}
						variant="callout"
					>
						{said}
					</AppText>
				</View>
			</View>
			{row.unread ? <Unread count={row.unread.count} /> : null}
		</PressScale>
	);
}

function Unread({ count }: { count?: string }) {
	if (!count) {
		return <View className="size-2.5 rounded-full bg-accent" />;
	}
	return (
		<View className="min-w-6 items-center rounded-full bg-accent px-2 py-0.5">
			<AppText color="accentForeground" variant="caption" weight="semibold">
				{count}
			</AppText>
		</View>
	);
}
