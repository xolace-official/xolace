import { type ComponentProps, type ReactElement, useState } from "react";
import { Holding } from "../holding";
import { Intro } from "../intro/intro";
import { useChatListScreen } from "./chat-list-data";
import { Chats } from "./chats";
import { ListHeader } from "./list-header";
import type { Filter } from "./list-model";
import type { Notice } from "./notices";

/** `menu` and `notices` are other features', which the route brings in. */
export function ChatListScreen({
	menu,
	notices = [],
}: {
	menu?: ReactElement | null;
	notices?: Notice[];
}) {
	const [filter, setFilter] = useState<Filter>("all");
	const [query, setQuery] = useState("");
	const { state } = useChatListScreen();
	if (filter === "requests" && state.requests.length === 0) {
		// The last one is answered or has lapsed: back to the chats, where one they accepted is.
		setFilter("all");
	}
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
			/>
		</>
	);
}

function Body(list: ComponentProps<typeof Chats>) {
	const { actions, state } = useChatListScreen();
	if (state.phase === "holding") {
		return <Holding onHelp={actions.openHelp} />;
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
