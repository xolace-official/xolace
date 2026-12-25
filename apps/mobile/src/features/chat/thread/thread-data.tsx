import { createContext, type ReactNode, use } from "react";
import type { ThreadState } from "../chat-model";
import { useThread } from "./use-thread";

export interface ThreadScreenData {
	actions: {
		copy: (text: string) => void;
		/** `id` is its row's. */
		deleteNotSent: (id: string) => void;
		loadOlder: () => void;
		openHelp: () => void;
		/** Whether it was sent. One that wasn't stays in the timeline, with the reason. */
		send: (text: string) => Promise<boolean>;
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
