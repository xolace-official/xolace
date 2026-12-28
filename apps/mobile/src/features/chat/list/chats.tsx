import { LegendList } from "@legendapp/list/react-native";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { PressScale } from "@/components/shared/press-scale";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { offered } from "../acts/acts";
import { ASKING } from "../asking/copy";
import { COPY } from "../copy";
import { AboveChats } from "./above-chats";
import { ChatItem } from "./chat-item";
import { useChatListScreen } from "./chat-list-data";
import { FIND_ROOM, FindXolacer } from "./find-xolacer";
import {
	type ChatRow,
	type Filter,
	listShown,
	xolaceShown,
} from "./list-model";
import type { Notice } from "./notices";
import { ListSkeleton } from "./skeleton";
import { UnreadBelow } from "./unread-below";
import { useListScroll } from "./use-list-scroll";
import { useOpenRow } from "./use-open-row";

const ROW_ESTIMATE = 72;
/** On iOS a row's worth of the list is behind the tab bar, which the saved chats don't have. */
const UNDER_TABS = process.env.EXPO_OS === "ios" ? 1 : 0;
const HALF_SEEN = { itemVisiblePercentThreshold: 50 };
const NONE: ChatRow[] = [];
const keyOf = (row: ChatRow) => row.id;

export function Chats({
	filter,
	notices,
	onFilter,
	query,
	toRequests,
}: {
	filter: Filter;
	notices: Notice[];
	onFilter: (filter: Filter) => void;
	query: string;
	toRequests?: string;
}) {
	const { actions, state } = useChatListScreen();
	// The title says when Xolace can't be reached, in place of the app's banner.
	useClaimOfflineMessage();
	const player = useMiniPlayerInset();
	const ready = state.phase === "ready";
	const all = ready ? state.rows : NONE;
	const rows = listShown(all, filter, query);
	const searching = query.trim() !== "";
	/** Pinned over the rows, so with nothing else to show there is still something. */
	const pinned =
		ready && xolaceShown(state.xolace, filter, query) !== undefined;
	const { away, below, list, scroll, toBelow } = useListScroll(rows, filter, {
		covered: state.saved ? 0 : UNDER_TABS,
		onPull:
			ready && !searching
				? () => onFilter(filter === "all" ? "unread" : "all")
				: undefined,
		query,
		toRequests,
	});
	const newest = rows[0]?.id;
	const openRow = useOpenRow(rows.map(offered).join());
	// With no chats yet, the button is in the middle of the screen, with what a chat is.
	const canFind = ready && !(state.saved || searching) && all.length > 0;
	return (
		// No view around the list: iOS collapses the large title only for a scroll view that comes
		// first on the screen.
		<>
			<LegendList
				className="flex-1 bg-background"
				contentContainerStyle={{
					paddingBottom: player + (canFind ? FIND_ROOM : 0),
				}}
				contentInsetAdjustmentBehavior="automatic"
				data={rows}
				estimatedItemSize={ROW_ESTIMATE}
				keyboardDismissMode="on-drag"
				keyboardShouldPersistTaps="handled"
				keyExtractor={keyOf}
				ListEmptyComponent={
					ready ? (
						<Nothing
							beside={pinned}
							filter={filter}
							onFilter={onFilter}
							onFind={state.saved ? undefined : actions.findXolacer}
							query={query.trim()}
						/>
					) : (
						<ListSkeleton />
					)
				}
				ListFooterComponent={
					!searching &&
					(filter === "requests" ||
						(filter === "unread" && (rows.length > 0 || pinned))) ? (
						<ShowAll onPress={() => onFilter("all")} />
					) : null
				}
				ListHeaderComponent={
					ready ? (
						<AboveChats
							away={away}
							filter={filter}
							notices={notices}
							onFilter={onFilter}
							query={query.trim()}
						/>
					) : null
				}
				// What they are reading stays where it is as chats move up past it. At the top they
				// see them come, and the one that moved is never what the list holds on to.
				maintainVisibleContentPosition={{
					data: away,
					shouldRestorePosition: (row) => row.id !== newest,
				}}
				ref={list}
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
				// The list rests above zero on iOS, under the header, and is sent back there.
				scrollToOverflowEnabled
				viewabilityConfig={HALF_SEEN}
				{...scroll}
				onScrollBeginDrag={(event) => {
					openRow.close();
					scroll.onScrollBeginDrag(event);
				}}
			/>
			<UnreadBelow
				aboveTabs={!state.saved}
				count={searching ? 0 : below}
				onPress={toBelow}
			/>
			{canFind ? <FindXolacer onPress={actions.findXolacer} /> : null}
		</>
	);
}

function Nothing({
	beside,
	filter,
	onFilter,
	onFind,
	query,
}: {
	/** What Xolace tells everyone is over it: found, or unread. */
	beside: boolean;
	filter: Filter;
	onFilter: (filter: Filter) => void;
	/** Not from the saved chats, which lead nowhere else. */
	onFind?: () => void;
	query: string;
}) {
	if (beside && (query || filter === "unread")) {
		return null;
	}
	if (query) {
		return (
			<AppText center className="px-8 py-14" color="muted" variant="callout">
				{COPY.list.noMatch(query)}
			</AppText>
		);
	}
	if (filter === "requests") {
		// They are above the list's rows, and it goes back to the chats after the last.
		return null;
	}
	if (filter === "all") {
		return (
			<EmptyState
				action={onFind ? { label: ASKING.find, onPress: onFind } : undefined}
				body={COPY.empty.body}
				className="pt-24"
				title={COPY.empty.title}
			/>
		);
	}
	return (
		<View className="items-center pt-10">
			<AppText color="muted" variant="callout">
				{COPY.list.noUnread}
			</AppText>
			<ShowAll onPress={() => onFilter("all")} />
		</View>
	);
}

function ShowAll({ onPress }: { onPress: () => void }) {
	return (
		<PressScale className="self-center px-4 py-3.5" onPress={onPress}>
			<AppText color="accentInk" variant="callout" weight="semibold">
				{COPY.list.showAll}
			</AppText>
		</PressScale>
	);
}
