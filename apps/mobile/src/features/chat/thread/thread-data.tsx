import { createContext, type ReactNode, use } from "react";
import type { ThreadState, Unread } from "../chat-model";
import type { TimelineItem } from "../item-text";
import type { Act } from "../list/acts";
import type { ChatRow } from "../list/list-model";
import type { Draft } from "../outbox/drafts";
import type { Reach } from "./timeline/card-row";
import type { MountedList } from "./use-at-newest";
import { useThread } from "./use-thread";

export type ThreadScreenState = ThreadState & {
	/** The server can do its part of `act` (`canDo`). */
	connected: boolean;
	/** Under the name, while Xolace can't be reached. */
	connection?: string;
	/** There are earlier messages, which can't be asked for without a connection. */
	cutShort: boolean;
	/** The blocked message that is in the field to edit. */
	editing?: TimelineItem["itemId"];
	/** What waits in their other chats, for the back button. */
	elsewhere?: Unread;
	/** The timeline's list, which says whether they are at the newest message. */
	list: MountedList;
	/** What they did with this chat in their own list. Not here until it is known. */
	own?: Pick<ChatRow, "archived" | "muted">;
	/** The other person is typing. */
	typing: boolean;
	/** How many of theirs came, and stay unread, while they read further up. */
	unseen: number;
};

export interface ThreadScreenData {
	actions: {
		/** Mutes or archives this chat. */
		act: (act: Act) => void;
		/** Keeps what they are writing, on this phone. */
		changeDraft: (next: (draft: Draft) => Draft) => void;
		copy: (text: string) => void;
		/** `id` is its row's. */
		deleteNotSent: (id: string) => void;
		/** What they are writing. Not state: only the field shows it, a key at a time. */
		draft: () => Draft;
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
	saved,
	children,
}: {
	conversationId: string;
	/** The launch cover is up, so nobody can read this yet. */
	covered: boolean;
	/** Only what this phone has, from an offline cold start. */
	saved?: boolean;
	children: ReactNode;
}) {
	return (
		<ThreadProvider value={useThread(conversationId, { covered, saved })}>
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
