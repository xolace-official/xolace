import { RequestItem } from "../requests/request-item";
import { RequestsRow } from "../requests/requests-row";
import { WaitingStrip } from "../waiting/waiting-strip";
import { ArchivedRow } from "./archived-row";
import { useChatListScreen } from "./chat-list-data";
import type { Filter } from "./list-model";
import { type Notice, Notices } from "./notices";

/** What comes before the chats. In the list, so that iOS's large title goes by one scroll view. */
export function AboveChats({
	away,
	filter,
	notices,
	onFilter,
}: {
	/** They have scrolled down from the top. */
	away: boolean;
	filter: Filter;
	notices: Notice[];
	onFilter: (filter: Filter) => void;
}) {
	const { actions, state } = useChatListScreen();
	if (filter === "requests") {
		return state.requests.map((request) => (
			<RequestItem
				key={request.id}
				onOpen={actions.openRequest}
				request={request}
			/>
		));
	}
	return filter === "all" ? (
		<>
			<WaitingStrip away={away} />
			<Notices others={notices} />
			<ArchivedRow count={state.archived ?? 0} onPress={actions.openArchived} />
			<RequestsRow
				count={state.requests.length}
				needs={state.needs}
				onPress={() => onFilter("requests")}
			/>
		</>
	) : null;
}
