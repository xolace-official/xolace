import type { DevState } from "@/dev/dev-state";
import { type ChatListState, chatListState, threadState } from "../chat-model";
import { ChatListProvider } from "../list/chat-list-data";
import { ChatListScreen } from "../list/chat-list-screen";
import { ThreadProvider } from "../thread/thread-data";
import { ThreadScreen } from "../thread/thread-screen";
import { INBOX, LONG_THREAD, MESSAGES, NOW, THREAD } from "./fixtures";

const LIVE = { live: true };
const noop = () => undefined;

const list = (state: ChatListState) => () => (
	<ChatListProvider value={{ actions: { open: noop, openHelp: noop }, state }}>
		<ChatListScreen />
	</ChatListProvider>
);

const thread =
	(conversation: typeof THREAD | null, items = MESSAGES) =>
	() => (
		<ThreadProvider
			value={{
				actions: {
					loadOlder: noop,
					openHelp: noop,
					send: () => Promise.resolve(true),
				},
				state: threadState(LIVE, conversation, items, NOW),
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
		id: "thread-gone",
		Screen: thread(null),
		title: "A chat that isn't theirs to open",
	},
];
