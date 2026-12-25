import { Stack } from "expo-router";
import { ActivityIndicator, FlatList, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { Loading } from "@/components/shared/loading";
import { cn } from "@/lib/cn";
import type { TimelineRow } from "../chat-model";
import { COPY } from "../copy";
import { Holding } from "../holding";
import { Composer } from "./composer";
import { useThreadScreen } from "./thread-data";

/** The tracer's plain thread; variant D's replaces it (#1296). */
export function ThreadScreen() {
	const { state, actions } = useThreadScreen();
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
	if (state.phase === "gone") {
		return (
			<View className="flex-1 justify-center bg-background">
				<EmptyState body={COPY.gone.body} title={COPY.gone.title} />
			</View>
		);
	}
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ title: state.name }} />
			<FlatList
				contentContainerClassName="gap-2 px-gutter py-3"
				data={state.rows}
				inverted
				keyboardDismissMode="interactive"
				keyboardShouldPersistTaps="handled"
				keyExtractor={(row) => row.id}
				onEndReached={actions.loadOlder}
				renderItem={({ item }) => <TimelineItem row={item} />}
			/>
			{state.canSend ? <Composer onSend={actions.send} /> : null}
		</View>
	);
}

function TimelineItem({ row }: { row: TimelineRow }) {
	if (row.kind === "note") {
		return (
			<AppText center className="py-2" color="muted" variant="caption">
				{row.text}
			</AppText>
		);
	}
	return (
		<View
			className={cn(
				"max-w-4/5 rounded-2xl px-3.5 py-2",
				row.mine ? "self-end bg-accent" : "self-start bg-surface-secondary"
			)}
			testID={row.mine ? "message-mine" : "message-theirs"}
		>
			<AppText
				color={row.mine ? "accentForeground" : "foreground"}
				variant="body"
			>
				{row.text}
			</AppText>
		</View>
	);
}
