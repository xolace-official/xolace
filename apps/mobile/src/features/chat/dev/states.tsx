import { View } from "react-native";
import { CantLoad } from "@/components/shared/loading";
import type { DevState } from "@/dev/dev-state";
import { type ChatListState, chatListState, threadState } from "../chat-model";
import { COPY } from "../copy";
import { ChatListProvider } from "../list/chat-list-data";
import { ChatListScreen } from "../list/chat-list-screen";
import { type Draft, NO_DRAFT } from "../outbox/drafts";
import { OpenSavedChats } from "../saved/open-saved-chats";
import type { Outgoing } from "../thread/outgoing";
import { ThreadProvider, type ThreadScreenState } from "../thread/thread-data";
import { ThreadScreen } from "../thread/thread-screen";
import {
	ANSWERED_INBOX,
	at,
	CHECKED,
	EDITED,
	EDITING,
	FOR_XOLACER,
	IN_CRISIS,
	IN_CRISIS_NO_LINES,
	INBOX,
	LONG_THREAD,
	MESSAGES,
	NOT_SENT,
	NOW,
	THREAD,
	TYPING,
	UNREAD_INBOX,
} from "./fixtures";

const LIVE = { live: true };
const noop = () => undefined;

const list =
	(state: ChatListState, title: string = COPY.title) =>
	() => (
		<ChatListProvider
			value={{
				actions: { open: noop, openHelp: noop },
				state: { ...state, title },
			}}
		>
			<ChatListScreen />
		</ChatListProvider>
	);

const thread =
	(
		conversation: Parameters<typeof threadState>[1],
		items = MESSAGES,
		outgoing: Outgoing[] = [],
		around: Partial<
			Pick<
				ThreadScreenState,
				| "connection"
				| "cutShort"
				| "editing"
				| "elsewhere"
				| "typing"
				| "unseen"
			>
		> = {},
		draft: Draft = NO_DRAFT
	) =>
	() => (
		<ThreadProvider
			value={{
				actions: {
					changeDraft: noop,
					copy: noop,
					deleteNotSent: noop,
					draft: () => draft,
					loadOlder: noop,
					openHelp: noop,
					reach: noop,
					send: noop,
					sendAgain: noop,
					setList: noop,
					typed: noop,
				},
				state: {
					...threadState(LIVE, conversation, items, outgoing, NOW),
					cutShort: false,
					list: null,
					typing: false,
					unseen: 0,
					...around,
				},
			}}
		>
			<ThreadScreen />
		</ThreadProvider>
	);

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "holding",
		Screen: list(chatListState({ live: false }, undefined)),
		title: "Chat v1 not live yet: the holding screen",
	},
	{
		id: "list",
		Screen: list(chatListState(LIVE, INBOX)),
		title: "One chat",
	},
	{
		id: "list-unread",
		Screen: list(chatListState(LIVE, UNREAD_INBOX)),
		title: "A chat with 3 unread messages, and one marked unread",
	},
	{
		id: "list-answered",
		Screen: list(chatListState(LIVE, ANSWERED_INBOX, TYPING)),
		title: "Your last message read, one not read, and one who is typing",
	},
	{
		id: "list-connecting",
		Screen: list(chatListState(undefined, UNREAD_INBOX), COPY.connecting),
		title: "Xolace can't be reached: this phone's copy, under Connecting…",
	},
	{
		id: "open-saved",
		Screen: () => (
			<View className="flex-1 items-center justify-center bg-background">
				<CantLoad className="items-center">
					<OpenSavedChats />
				</CantLoad>
			</View>
		),
		title:
			"Started while Xolace can't be reached: the way to this phone's chats",
	},
	{
		id: "list-empty",
		Screen: list(chatListState(LIVE, [])),
		title: "No chats yet",
	},
	{
		id: "list-loading",
		Screen: list(chatListState(LIVE, undefined)),
		title: "Chats loading",
	},
	{
		id: "thread",
		Screen: thread(THREAD),
		title: "A thread: an event, theirs and mine",
	},
	{
		id: "thread-long",
		Screen: thread(THREAD, LONG_THREAD),
		title: "A thread over two days: groups, tails and big emoji",
	},
	{
		id: "thread-read",
		Screen: thread({ ...THREAD, theirReadOrdinal: 8 }, LONG_THREAD, [], {
			elsewhere: { count: "3", spoken: "3 unread messages" },
			typing: true,
		}),
		title: "Read up to yesterday's last, sent after it, and they are typing",
	},
	{
		id: "thread-unseen",
		Screen: thread(THREAD, LONG_THREAD, [], { unseen: 3 }),
		title: "The pill, for 3 new messages further down",
	},
	{
		id: "thread-not-sent",
		Screen: thread(THREAD, MESSAGES, NOT_SENT),
		title:
			"Two messages the server refused, with the reasons, and one that waited a day",
	},
	{
		id: "thread-checked",
		Screen: thread(THREAD, CHECKED),
		title: "One message blocked by the check, with Edit, and one being checked",
	},
	{
		id: "thread-editing",
		Screen: thread(THREAD, CHECKED, [], { editing: EDITED }, EDITING),
		title: "That blocked message in the field to edit, with a way out",
	},
	{
		id: "thread-crisis",
		Screen: thread(THREAD, IN_CRISIS),
		title: "The card with help lines, for someone in crisis",
	},
	{
		id: "thread-crisis-no-lines",
		Screen: thread(THREAD, IN_CRISIS_NO_LINES),
		title: "The same card where we know no lines for their country",
	},
	{
		id: "thread-crisis-guide",
		Screen: thread(THREAD, FOR_XOLACER),
		title: "The Xolacer's card: how to respond to a crisis",
	},
	{
		id: "thread-restricted",
		Screen: thread(
			{
				...THREAD,
				composer: { state: "restricted", until: at(-1, 9) },
			},
			LONG_THREAD
		),
		title: "A thread they can read but not send in, until tomorrow",
	},
	{
		id: "thread-cut-short",
		Screen: thread(THREAD, MESSAGES, [], {
			connection: COPY.waitingForNetwork,
			cutShort: true,
		}),
		title: "Offline, with earlier messages that aren't on this phone",
	},
	{
		id: "thread-gone",
		Screen: thread(null),
		title: "A chat that isn't theirs to open",
	},
];
