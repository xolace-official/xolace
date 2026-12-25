import { createContext, type ReactNode, use } from "react";
import type { ChatListState } from "../chat-model";
import { useChatList } from "./use-chat-list";

export interface ChatListScreenData {
	actions: {
		open: (conversationId: string) => void;
		openHelp: () => void;
	};
	state: ChatListState;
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

export function ChatListData({ children }: { children: ReactNode }) {
	return <ChatListProvider value={useChatList()}>{children}</ChatListProvider>;
}

export function useChatListScreen(): ChatListScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useChatListScreen outside ChatListData");
	}
	return value;
}
