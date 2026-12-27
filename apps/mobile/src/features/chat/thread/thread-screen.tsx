import type { ReactNode } from "react";
import { ActivityIndicator, View } from "react-native";
import { EmptyState } from "@/components/shared/empty-state";
import { Loading } from "@/components/shared/loading";
import type { ThreadState } from "../chat-model";
import { COPY } from "../copy";
import { Holding } from "../holding";
import { ThreadHeader } from "./header/thread-header";
import { type MessageMenuState, useMessageMenu } from "./menu/use-message-menu";
import { OpenThread } from "./open-thread";
import { useThreadScreen } from "./thread-data";
import type { TimelineRow } from "./timeline/rows";

const NO_ROWS: TimelineRow[] = [];

export function ThreadScreen() {
	const { state, actions } = useThreadScreen();
	const ready = state.phase === "ready" ? state : undefined;
	// Here, because the header has to know of it too.
	const messageMenu = useMessageMenu(
		ready?.rows ?? NO_ROWS,
		ready !== undefined && ready.closed === undefined
	);
	return (
		<View className="flex-1 bg-background">
			{body(state, messageMenu, actions.openHelp)}
			<ThreadHeader behindMenu={messageMenu.menu !== null} who={ready} />
		</View>
	);
}

function body(
	state: ThreadState,
	messageMenu: MessageMenuState,
	onHelp: () => void
): ReactNode {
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
			return <OpenThread messageMenu={messageMenu} thread={state} />;
	}
}
