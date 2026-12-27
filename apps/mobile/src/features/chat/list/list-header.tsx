import Badge from "@expo/material-symbols/badge.xml";
import Bedtime from "@expo/material-symbols/bedtime.xml";
import Edit from "@expo/material-symbols/edit.xml";
import FilterList from "@expo/material-symbols/filter_list.xml";
import Forum from "@expo/material-symbols/forum.xml";
import Info from "@expo/material-symbols/info.xml";
import MarkChatUnread from "@expo/material-symbols/mark_chat_unread.xml";
import Person from "@expo/material-symbols/person.xml";
import PersonAdd from "@expo/material-symbols/person_add.xml";
import PlayCircle from "@expo/material-symbols/play_circle.xml";
import { Stack } from "expo-router";
import type { ReactElement } from "react";
import { useHeaderOptions } from "@/lib/header-options";
import { countOf } from "../chat-model";
import { COPY } from "../copy";
import { type ChatListScreenData, useChatListScreen } from "./chat-list-data";
import type { Filter } from "./list-model";

const IOS = process.env.EXPO_OS === "ios";
const ICONS = {
	filter: IOS ? "line.3.horizontal.decrease" : FilterList,
	pause: IOS ? "moon.zzz" : Bedtime,
	profile: IOS ? "person.crop.circle" : Person,
	resume: IOS ? "play.circle" : PlayCircle,
} as const;

const FILTERS = [
	{
		icon: IOS ? "bubble.left.and.bubble.right" : Forum,
		value: "all",
	},
	{ icon: IOS ? "message.badge" : MarkChatUnread, value: "unread" },
	{
		icon: IOS ? "person.crop.circle.badge.plus" : PersonAdd,
		value: "requests",
	},
] as const;

/**
 * The title, the search field and the menus. `others` are the menus of the features that own
 * them: elements of `Stack.Toolbar`, which reads its children and takes no components.
 */
export function ListHeader({
	filter,
	onFilter,
	onSearch,
	others,
}: {
	filter: Filter;
	onFilter: (filter: Filter) => void;
	onSearch: (query: string) => void;
	others?: ReactElement | null;
}) {
	const large = useHeaderOptions("large");
	const { actions, state } = useChatListScreen();
	const { connecting, needs, phase, saved } = state;
	if (phase === "intro") {
		// It has a title of its own. Any `Stack.Toolbar`, even an empty one, shows the header.
		return <Stack.Screen options={{ headerShown: false }} />;
	}
	const listed = phase !== "holding";
	const filterMenu = listed
		? // The saved chats have no way into the app, where the intro is.
			menuOfFilters(filter, onFilter, {
				onWhatsNew: saved ? undefined : actions.openWhatsNew,
				requests: requestsLabel(state, filter),
			})
		: null;
	return (
		<>
			<Stack.Screen
				options={{
					...large,
					headerShown: true,
					title: titleOf(filter, connecting),
				}}
			/>
			{listed ? (
				<Stack.SearchBar
					// Tucked away, iOS leaves a gap in its place on the way back from a saved chat.
					hideWhenScrolling={!saved}
					onCancelButtonPress={() => onSearch("")}
					onChangeText={(e) => onSearch(e.nativeEvent.text)}
					onClose={() => onSearch("")}
					placeholder={COPY.list.search}
					// Left to iOS 26, it moves to the bottom of a screen without tabs: the saved chats.
					placement="stacked"
				/>
			) : null}
			{/* The saved chats have their way back on the left. */}
			{saved ? null : (
				<Stack.Toolbar placement="left">{filterMenu}</Stack.Toolbar>
			)}
			<Stack.Toolbar placement="right">
				{saved ? filterMenu : null}
				{state.xolacer?.published
					? menuOfProfile(state.xolacer.paused, needs, actions)
					: null}
				{others}
			</Stack.Toolbar>
		</>
	);
}

function titleOf(filter: Filter, connecting: boolean) {
	if (connecting) {
		return COPY.connecting;
	}
	return filter === "all" ? COPY.title : COPY.list.filters[filter];
}

/** Only for a Xolacer with some waiting, or who is looking at them. */
function requestsLabel(
	{ needs, requests }: ChatListScreenData["state"],
	filter: Filter
) {
	const count = countOf(requests.length)?.count;
	const label = COPY.list.filters.requests;
	if (count) {
		return needs ? label : `${label} (${count})`;
	}
	return filter === "requests" ? label : undefined;
}

const menuOfFilters = (
	now: Filter,
	onFilter: (filter: Filter) => void,
	{ onWhatsNew, requests }: { onWhatsNew?: () => void; requests?: string }
) => (
	<Stack.Toolbar.Menu
		accessibilityLabel={COPY.list.filter}
		icon={ICONS.filter}
		title={COPY.list.menuTitle}
	>
		{FILTERS.filter(({ value }) => requests || value !== "requests").map(
			({ icon, value }) => (
				<Stack.Toolbar.MenuAction
					icon={icon}
					isOn={now === value}
					key={value}
					onPress={() => onFilter(value)}
				>
					{value === "requests" ? requests : COPY.list.filters[value]}
				</Stack.Toolbar.MenuAction>
			)
		)}
		{onWhatsNew ? (
			<Stack.Toolbar.Menu inline title="">
				<Stack.Toolbar.MenuAction
					icon={IOS ? "sparkles" : Info}
					onPress={onWhatsNew}
				>
					{COPY.intro.reopen}
				</Stack.Toolbar.MenuAction>
			</Stack.Toolbar.Menu>
		) : null}
	</Stack.Toolbar.Menu>
);

function menuOfProfile(
	paused: boolean,
	needs: string | undefined,
	actions: ChatListScreenData["actions"]
) {
	const { xolacer } = COPY;
	return (
		<Stack.Toolbar.Menu
			accessibilityLabel={paused ? xolacer.menuPaused : xolacer.menu}
			icon={paused ? ICONS.pause : ICONS.profile}
			separateBackground
			title={paused ? xolacer.pausedTitle : xolacer.menu}
		>
			<Stack.Toolbar.MenuAction
				icon={IOS ? "person.text.rectangle" : Badge}
				onPress={actions.seeProfile}
			>
				{xolacer.see}
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.MenuAction
				icon={IOS ? "pencil" : Edit}
				onPress={actions.editProfile}
			>
				{xolacer.edit}
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.Menu inline title="">
				<Stack.Toolbar.MenuAction
					// Others see it, so it never looks done before the server has it.
					disabled={needs !== undefined}
					icon={paused ? ICONS.resume : ICONS.pause}
					onPress={() => actions.setPaused(!paused)}
					subtitle={needs ?? (paused ? xolacer.resumeBody : xolacer.pauseBody)}
				>
					{paused ? xolacer.resume : xolacer.pause}
				</Stack.Toolbar.MenuAction>
			</Stack.Toolbar.Menu>
		</Stack.Toolbar.Menu>
	);
}
