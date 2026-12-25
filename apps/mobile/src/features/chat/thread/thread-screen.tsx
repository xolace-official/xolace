import type { ReactNode } from "react";
import { ActivityIndicator, View } from "react-native";
import { EmptyState } from "@/components/shared/empty-state";
import { Loading } from "@/components/shared/loading";
import type { ThreadState } from "../chat-model";
import { COPY } from "../copy";
import { Holding } from "../holding";
import { ThreadHeader } from "./header/thread-header";
import { OpenThread } from "./open-thread";
import { useThreadScreen } from "./thread-data";

export function ThreadScreen() {
	const { state, actions } = useThreadScreen();
	return (
		<View className="flex-1 bg-background">
			{body(state, actions.openHelp)}
			<ThreadHeader who={state.phase === "ready" ? state : undefined} />
		</View>
	);
}

function body(state: ThreadState, onHelp: () => void): ReactNode {
	switch (state.phase) {
		case "holding":
			return <Holding onHelp={onHelp} />;
		case "loading":
			return (
				<View className="flex-1 justify-center">
					<Loading>
						<ActivityIndicator accessibilityLabel={COPY.loading} />
					</Loading>
				</View>
			);
		case "gone":
			return (
				<View className="flex-1 justify-center">
					<EmptyState body={COPY.gone.body} title={COPY.gone.title} />
				</View>
			);
		default:
			return <OpenThread thread={state} />;
	}
}
