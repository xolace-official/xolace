import { LegendList } from "@legendapp/list/react-native";
import { EmptyState } from "@/components/shared/empty-state";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { offered } from "../acts/acts";
import { COPY } from "../copy";
import { OffPage } from "../off-page";
import { useArchivedScreen } from "./archived-data";
import { ChatItem } from "./chat-item";
import type { ChatRow } from "./list-model";
import { ListSkeleton } from "./skeleton";
import { useOpenRow } from "./use-open-row";

const ROW_ESTIMATE = 72;
const NONE: ChatRow[] = [];
const keyOf = (row: ChatRow) => row.id;

export function ArchivedScreen() {
	const { actions, state } = useArchivedScreen();
	const player = useMiniPlayerInset();
	const ready = state.phase === "ready";
	const rows = ready ? state.rows : NONE;
	const openRow = useOpenRow(rows.map(offered).join());
	if (state.phase === "holding" || state.phase === "banned") {
		return (
			<OffPage
				off={state}
				onEmail={actions.emailSupport}
				onHelp={actions.openHelp}
			/>
		);
	}
	return (
		<LegendList
			className="flex-1 bg-background"
			contentContainerStyle={{ paddingBottom: player }}
			contentInsetAdjustmentBehavior="automatic"
			data={rows}
			estimatedItemSize={ROW_ESTIMATE}
			keyExtractor={keyOf}
			ListEmptyComponent={
				ready ? (
					<EmptyState
						art="trunk"
						body={COPY.archived.body}
						className="pt-16"
						title={COPY.archived.empty}
					/>
				) : (
					<ListSkeleton />
				)
			}
			onEndReached={actions.loadMore}
			onScrollBeginDrag={openRow.close}
			renderItem={({ item }) => (
				<ChatItem
					connected={state.connected}
					connecting={state.connecting}
					onAct={actions.act}
					onOpen={actions.open}
					openRow={openRow}
					row={item}
				/>
			)}
		/>
	);
}
