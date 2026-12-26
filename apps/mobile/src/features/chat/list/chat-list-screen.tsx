import { type ReactElement, useState } from "react";
import { Holding } from "../holding";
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
	const { actions, state } = useChatListScreen();
	const [filter, setFilter] = useState<Filter>("all");
	const [query, setQuery] = useState("");
	return (
		<>
			<ListHeader
				filter={filter}
				onFilter={setFilter}
				onSearch={setQuery}
				others={menu}
			/>
			{state.phase === "holding" ? (
				<Holding onHelp={actions.openHelp} />
			) : (
				<Chats
					filter={filter}
					notices={notices}
					onFilter={setFilter}
					query={query}
				/>
			)}
		</>
	);
}
