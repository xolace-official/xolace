import { createContext, type ReactNode, use } from "react";
import type { ThreadState } from "../chat-model";
import type { TimelineItem } from "../item-text";
import { useThread } from "./use-thread";

export interface ThreadScreenData {
	actions: {
		/** Rings a number from a card. */
		call: (number: string) => void;
		copy: (text: string) => void;
		/** `id` is its row's. */
		deleteNotSent: (id: string) => void;
		loadOlder: () => void;
		openHelp: () => void;
		/**
		 * One the server refuses stays in the timeline, with the reason. `replaces` is the blocked
		 * message it is an edit of, which goes once this one is sent.
		 */
		send: (text: string, replaces?: TimelineItem["itemId"]) => Promise<void>;
	};
	state: ThreadState;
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
	children,
}: {
	conversationId: string;
	children: ReactNode;
}) {
	return (
		<ThreadProvider value={useThread(conversationId)}>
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
