import { captureMessage } from "@sentry/react-native";
import { useEffect } from "react";
import { useSigningOut } from "@/lib/signing-out";
import { CHAT_V1_MOUNTED } from "../mounted";
import { followChatOwner } from "./chat-store";

/**
 * Opens this phone's copy of the signed-in person's chats, and wipes it as soon as that person
 * changes: a sign-out, a deleted account, a session that Clerk or `AuthSyncGuard` ends, or someone
 * else. Null is signed out; undefined while Clerk hasn't said, as when it can't load offline. A
 * sign-out counts from its start, so one that Clerk's server doesn't hear of leaves no chats here.
 */
export function useChatLocalData(clerkUserId: string | null | undefined) {
	const userId = useSigningOut() ? null : clerkUserId;
	// biome-ignore lint/plugin/no-unreasoned-effect: opens or deletes the chat database on this phone.
	useEffect(() => {
		if (CHAT_V1_MOUNTED && userId !== undefined) {
			const { opened, wiped } = followChatOwner(userId);
			// Never the errors themselves, which can carry SQL and paths.
			wiped.catch(() => {
				captureMessage("Chat's data on this phone wasn't all deleted", "error");
			});
			// What the server gives is then kept in memory, until the app closes.
			opened.catch(() => {
				captureMessage("Chat's database on this phone didn't open", "warning");
			});
		}
	}, [userId]);
}
