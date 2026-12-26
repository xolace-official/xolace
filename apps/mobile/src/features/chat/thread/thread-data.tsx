import { createContext, type ReactNode, use } from "react";
import type { ThreadState, Unread } from "../chat-model";
import type { TimelineItem } from "../item-text";
import type { Reach } from "./timeline/card-row";
import type { MountedList } from "./use-at-newest";
import { useThread } from "./use-thread";

export type ThreadScreenState = ThreadState & {
	/** There are earlier messages, which can't be asked for without a connection. */
	cutShort: boolean;
	/** What waits in their other chats, for the back button. */
	elsewhere?: Unread;
	/** The timeline's list, which says whether they are at the newest message. */
	list: MountedList;
	/** The other person is typing. */
	typing: boolean;
	/** How many of theirs came, and stay unread, while they read further up. */
	unseen: number;
};

export interface ThreadScreenData {
	actions: {
		copy: (text: string) => void;
		/** `id` is its row's. */
		deleteNotSent: (id: string) => void;
		loadOlder: () => void;
		openHelp: () => void;
		/** Opens the phone's calls, or a text ready to send, for a line on a card. */
		reach: (reach: Reach) => void;
		/**
		 * It waits in the outbox until the server has it. One the server refuses stays in the
		 * timeline, with the reason. `replaces` is the blocked message it is an edit of, which goes
		 * once this one is sent.
		 */
		send: (text: string, replaces?: TimelineItem["itemId"]) => void;
		/** For one that wasn't sent and still can be. `id` is its row's. */
		sendAgain: (id: string) => void;
		/** The timeline's list came on screen, or went. Must stay the same function: it is a ref. */
		setList: (list: MountedList) => void;
		/** The field changed, with something in it. */
		typed: () => void;
	};
	state: ThreadScreenState;
}

const Context = createContext<ThreadScreenData | null>(null);

export function ThreadProvider({
	value,
	children,
}: {
	value: ThreadScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ThreadData({
	conversationId,
	covered,
	children,
}: {
	conversationId: string;
	/** The launch cover is up, so nobody can read this yet. */
	covered: boolean;
	children: ReactNode;
}) {
	return (
		<ThreadProvider value={useThread(conversationId, covered)}>
			{children}
		</ThreadProvider>
	);
}

export function useThreadScreen(): ThreadScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useThreadScreen outside ThreadData");
	}
	return value;
}
