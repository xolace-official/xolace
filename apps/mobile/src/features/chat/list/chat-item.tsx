import { type Act, archiveAct, muteAct, readAct } from "../acts/acts";
import { ChatRowView } from "./chat-row";
import { type ChatRow, spokenRow } from "./list-model";
import { RowMenu } from "./row-menu";
import { SwipeRow } from "./swipe-row";
import type { OpenRow } from "./use-open-row";

/** A chat in a list, with what they can do with it: by a swipe, a long press or a screen reader. */
export function ChatItem({
	connected,
	connecting,
	onAct,
	onOpen,
	openRow,
	row,
}: {
	/** The server can do its part (`canDo`). */
	connected: boolean;
	/** Xolace can't be reached, and the screen says so. */
	connecting: boolean;
	onAct: (row: ChatRow, act: Act) => void;
	onOpen: (id: ChatRow["id"]) => void;
	openRow: OpenRow;
	row: ChatRow;
}) {
	const act = (what: Act) => {
		openRow.close();
		onAct(row, what);
	};
	return (
		<SwipeRow
			connected={connected}
			// To the right, a swipe among the archived is the way back to the list.
			leading={row.archived ? undefined : [readAct(row)]}
			onAct={act}
			openRow={openRow}
			trailing={[muteAct(row), archiveAct(row)]}
		>
			<RowMenu
				connected={connected}
				label={spokenRow(row, connecting)}
				onAct={act}
				onPress={() => {
					openRow.close();
					onOpen(row.id);
				}}
				row={row}
			>
				<ChatRowView row={row} />
			</RowMenu>
		</SwipeRow>
	);
}
