import { type ComponentProps, type ReactElement, useState } from "react";
import { Intro } from "../intro/intro";
import { OffPage } from "../off-page";
import { useChatListScreen } from "./chat-list-data";
import { Chats } from "./chats";
import { ListHeader } from "./list-header";
import type { Notice } from "./notices";
import { useFilter } from "./use-filter";

/** `menu` and `notices` are other features', which the route brings in. */
export function ChatListScreen({
	menu,
	notices = [],
	toRequests,
}: {
	menu?: ReactElement | null;
	notices?: Notice[];
	/** New each time they come to see the requests they sent. */
	toRequests?: string;
}) {
	const { state } = useChatListScreen();
	const [filter, setFilter] = useFilter(state.requests.length, toRequests);
	const [query, setQuery] = useState("");
	return (
		<>
			<ListHeader
				filter={filter}
				onFilter={setFilter}
				onSearch={setQuery}
				others={menu}
			/>
			<Body
				filter={filter}
				notices={notices}
				onFilter={setFilter}
				query={query}
				toRequests={toRequests}
			/>
		</>
	);
}

function Body(list: ComponentProps<typeof Chats>) {
	const { actions, state } = useChatListScreen();
	if (state.phase === "holding" || state.phase === "banned") {
		return (
			<OffPage
				off={state}
				onEmail={actions.emailSupport}
				onHelp={actions.openHelp}
			/>
		);
	}
	if (state.phase === "intro") {
		return (
			<Intro
				hadOldChats={state.hadOldChats}
				inTabs
				onContinue={actions.continueIntro}
				onPolicy={actions.openPolicy}
			/>
		);
	}
	return <Chats {...list} />;
}
