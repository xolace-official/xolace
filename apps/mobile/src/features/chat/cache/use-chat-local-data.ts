import { captureMessage } from "@sentry/react-native";
import { useEffect } from "react";
import { CHAT_V1_MOUNTED } from "../mounted";
import { followChatOwner } from "./chat-cache";

/**
 * Opens this phone's copy of the signed-in person's chats, and wipes it as soon as that person
 * changes: a sign-out, a deleted account, a session that Clerk or `AuthSyncGuard` ends, or someone
 * else. Null is signed out; undefined while Clerk hasn't said, as when it can't load offline.
 */
export function useChatLocalData(userId: string | null | undefined) {
	// biome-ignore lint/plugin/no-unreasoned-effect: opens or deletes the chat database on this phone.
	useEffect(() => {
		if (CHAT_V1_MOUNTED && userId !== undefined) {
			followChatOwner(userId).catch(() => {
				// Never the error itself, which can name what it was deleting.
				captureMessage("Chat's data on this phone wasn't all deleted", "error");
			});
		}
	}, [userId]);
}
