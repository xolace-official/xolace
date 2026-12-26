import { useEffect } from "react";
import { useCachedInbox } from "../cache/chat-cache";
import { openLastChats } from "../cache/chat-store";
import { CHAT_V1_MOUNTED } from "../mounted";
import { useOutbox } from "../outbox/use-outbox";
import { useSavedPlace } from "./place";

/**
 * Whether the message that Xolace can't be reached can offer chats: those of the last person signed
 * in on this phone, where it has any (`openLastChats` says why they are theirs). For its route.
 */
export function useSavedChats(): boolean {
	useSavedPlace(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: opens the chat database on this phone, which Clerk would have said to.
	useEffect(() => {
		if (CHAT_V1_MOUNTED) {
			// Nothing to offer then. What the server gives later finds its way without it.
			openLastChats().catch(() => undefined);
		}
	}, []);
	return Boolean(useCachedInbox()?.length);
}

/**
 * What goes on while the saved chats are open. Nothing is sent: who this is hasn't been confirmed.
 * What they write waits in the outbox, and goes once the same person is signed in.
 */
export function useSavedHost() {
	useOutbox(false);
}
