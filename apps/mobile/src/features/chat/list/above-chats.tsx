import { RequestItem } from "../requests/request-item";
import { RequestsRow } from "../requests/requests-row";
import { WaitingStrip } from "../waiting/waiting-strip";
import { ArchivedRow } from "./archived-row";
import { useChatListScreen } from "./chat-list-data";
import { type Filter, xolaceShown } from "./list-model";
import { type Notice, Notices } from "./notices";
import { XolaceRow } from "./xolace-row";

/** What comes before the chats. In the list, so that iOS's large title goes by one scroll view. */
export function AboveChats({
	away,
	filter,
	notices,
	onFilter,
	query,
}: {
	/** They have scrolled down from the top. */
	away: boolean;
	filter: Filter;
	notices: Notice[];
	onFilter: (filter: Filter) => void;
	query: string;
}) {
	const { actions, state } = useChatListScreen();
	const xolace =
		state.phase === "ready"
			? xolaceShown(state.xolace, filter, query)
			: undefined;
	// A search looks for a name, whatever the filter.
	if (query) {
		return xolace ? <XolaceRow row={xolace} /> : null;
	}
	if (filter === "requests") {
		return state.requests.map((request) => (
			<RequestItem
				key={request.id}
				onOpen={actions.openRequest}
				request={request}
			/>
		));
	}
	return (
		<>
			{filter === "all" ? (
				<>
					<WaitingStrip away={away} />
					<Notices others={notices} />
					<ArchivedRow
						count={state.archived ?? 0}
						onPress={actions.openArchived}
					/>
					<RequestsRow
						count={state.requests.length}
						needs={state.needs}
						onPress={() => onFilter("requests")}
					/>
				</>
			) : null}
			{xolace ? <XolaceRow row={xolace} /> : null}
		</>
	);
}
