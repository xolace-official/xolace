import { type ReactNode, useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Loading } from "@/components/shared/loading";
import { canIn, type ThreadState } from "../chat-model";
import { COPY } from "../copy";
import { OffPage } from "../off-page";
import { Gone } from "./gone";
import { headerHeight, ThreadHeader } from "./header/thread-header";
import { type MessageMenuState, useMessageMenu } from "./menu/use-message-menu";
import { OpenThread } from "./open-thread";
import { type ThreadScreenData, useThreadScreen } from "./thread-data";
import type { TimelineRow } from "./timeline/rows";

const NO_ROWS: TimelineRow[] = [];

export function ThreadScreen() {
	const { state, actions } = useThreadScreen();
	const top = headerHeight(useSafeAreaInsets().top);
	const ready = state.phase === "ready" ? state : undefined;
	// Here, because the header has to know of it too.
	const messageMenu = useMessageMenu(ready?.rows ?? NO_ROWS, canIn(ready));
	const menuOpen = messageMenu.menu !== null;
	const { holdRating } = actions;
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the timer that raises the rating sheet of a menu that only this screen knows of.
	useEffect(() => {
		holdRating("message menu", menuOpen);
	}, [holdRating, menuOpen]);
	return (
		<View className="flex-1 bg-background">
			{body(state, messageMenu, actions, top)}
			<ThreadHeader behindMenu={menuOpen} who={ready} />
		</View>
	);
}

function body(
	state: ThreadState,
	messageMenu: MessageMenuState,
	{
		copy,
		emailSupport,
		openHelp,
	}: Pick<ThreadScreenData["actions"], "copy" | "emailSupport" | "openHelp">,
	/** How much of it the header covers. */
	top: number
): ReactNode {
	switch (state.phase) {
		case "banned":
		case "holding":
			return (
				<OffPage
					off={state}
					onCopy={copy}
					onEmail={emailSupport}
					onHelp={openHelp}
					top={top}
				/>
			);
		case "loading":
			return (
				<View className="flex-1 justify-center">
					<Loading>
						<ActivityIndicator accessibilityLabel={COPY.loading} />
					</Loading>
				</View>
			);
		case "gone":
			return <Gone left={state.left} onCopy={copy} />;
		default:
			return <OpenThread messageMenu={messageMenu} thread={state} />;
	}
}
