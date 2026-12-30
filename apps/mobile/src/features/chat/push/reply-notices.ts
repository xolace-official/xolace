import { useEffect } from "react";
import { create } from "zustand";
import { clearReplyNotices } from "@/modules/chat-push";
import { useCachedChats, useCachedInbox } from "../cache/chat-cache";
import type { ServerItem } from "../item-text";

/**
 * By `clientId`, the messages that the server has and is still checking. Only for as long as the
 * app runs: after that the notice stays until they open the chat, which it asks them to.
 */
const useChecked = create<ReadonlySet<string>>(() => new Set());

/**
 * The server has this message of theirs. A notice that nobody knows whether it was sent is taken
 * back only once it was let through: of one that was blocked it still says to look in the chat.
 */
export function replyIsThere(clientId: string, state: ServerItem["state"]) {
	const checked = new Set(useChecked.getState());
	checked.delete(clientId);
	if (state === "released") {
		clearReplyNotices([clientId]);
	} else if (state === "pending") {
		checked.add(clientId);
	}
	useChecked.setState(checked, true);
}

/** Hears how those checks end. */
export function useReplyNotices() {
	const checked = useChecked();
	const chats = useCachedChats();
	const inbox = useCachedInbox();
	// biome-ignore lint/plugin/no-unreasoned-effect: takes back the phone's notices of what the server has let through.
	useEffect(() => {
		if (checked.size === 0) {
			return;
		}
		const items = [
			...[...chats.values()].flatMap((chat) => chat.items),
			...(inbox ?? []).flatMap(({ lastItem }) => lastItem ?? []),
		];
		// The two can differ for a moment: whichever has heard of the end is right.
		const ended = items.find(
			({ clientId, state }) =>
				clientId !== undefined && checked.has(clientId) && state !== "pending"
		);
		if (ended?.clientId) {
			replyIsThere(ended.clientId, ended.state);
		}
	}, [chats, checked, inbox]);
}
