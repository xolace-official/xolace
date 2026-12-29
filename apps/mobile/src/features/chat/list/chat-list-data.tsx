import { createContext, type ReactNode, use } from "react";
import type { Act } from "../acts/acts";
import type { RequestRow } from "../requests/requests-model";
import type { StripRow } from "../waiting/waiting-model";
import type { ChatListState, ChatRow, XolaceRow } from "./list-model";
import { useChatList } from "./use-chat-list";

export interface ChatListScreenData {
	actions: {
		act: (row: ChatRow | XolaceRow, act: Act) => void;
		/** On from the one-time intro, for good. */
		continueIntro: () => void;
		editProfile: () => void;
		/** About a ban they think is a mistake. */
		emailSupport: () => void;
		/** Everyone they could ask for a chat. */
		findXolacer: () => void;
		open: (conversationId: string) => void;
		openArchived: () => void;
		openHelp: () => void;
		openPolicy: () => void;
		openRequest: (id: RequestRow["id"]) => void;
		/** What became of a request they sent, or happens next with it. */
		openWaiting: (id: StripRow["id"]) => void;
		/** The intro again, whenever they want it. */
		openWhatsNew: () => void;
		seeProfile: () => void;
		/** Whether new requests reach them. Their chats carry on. */
		setPaused: (paused: boolean) => void;
		setUpProfile: () => void;
		/** Whether the strip is where they can see it. */
		showStrip: (showing: boolean) => void;
	};
	state: ChatListState & {
		/** How many they have archived. Absent until it is known. */
		archived?: number;
		/** The server can do its part of what they do with a chat (`canDo`). */
		connected: boolean;
		/** Xolace can't be reached. */
		connecting: boolean;
		/** Why what the server must do is greyed, while Xolace can't be reached. */
		needs?: string;
		/** To them as a Xolacer, still to be answered. */
		requests: RequestRow[];
		/** Only what this phone has, with nobody signed in yet: nothing here leads into the app. */
		saved: boolean;
		/** The requests they sent, over the chats: each waits, or was answered. */
		strip: StripRow[];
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
