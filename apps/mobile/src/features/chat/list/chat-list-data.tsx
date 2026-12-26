import { createContext, type ReactNode, use } from "react";
import type { ChatListState } from "./list-model";
import { useChatList } from "./use-chat-list";

export interface ChatListScreenData {
	actions: {
		editProfile: () => void;
		open: (conversationId: string) => void;
		openHelp: () => void;
		seeProfile: () => void;
		/** Whether new requests reach them. Their chats carry on. */
		setPaused: (paused: boolean) => void;
		setUpProfile: () => void;
	};
	state: ChatListState & {
		/** Xolace can't be reached. */
		connecting: boolean;
		/** Why what the server must do is greyed, while Xolace can't be reached. */
		needs?: string;
		/** Only what this phone has, with nobody signed in yet: nothing here leads into the app. */
		saved: boolean;
		/** Absent for someone who isn't a Xolacer, and until it is known. */
		xolacer?: { paused: boolean; published: boolean };
	};
}

const Context = createContext<ChatListScreenData | null>(null);

export function ChatListProvider({
	value,
	children,
}: {
	value: ChatListScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ChatListData({
	saved,
	children,
}: {
	/** Only what this phone has, from an offline cold start. */
	saved?: boolean;
	children: ReactNode;
}) {
	return (
		<ChatListProvider value={useChatList({ saved })}>
			{children}
		</ChatListProvider>
	);
}

export function useChatListScreen(): ChatListScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useChatListScreen outside ChatListData");
	}
	return value;
}
