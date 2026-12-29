import { captureMessage } from "@sentry/react-native";
import { useEffect } from "react";
import { useSigningOut } from "@/lib/signing-out";
import type { Status } from "../chat-model";
import { CHAT_V1_MOUNTED } from "../mounted";
import {
	closeChats,
	followChatOwner,
	reopenChats,
	useChatGeneration,
	useChatOwner,
} from "./chat-store";

// Never the errors themselves, which can carry SQL and paths.
const sayNotWiped = () => {
	captureMessage("Chat's data on this phone wasn't all deleted", "error");
};
/** What the server gives is then kept in memory, until the app closes. */
const sayNotOpened = () => {
	captureMessage("Chat's database on this phone didn't open", "warning");
};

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
			wiped.catch(sayNotWiped);
			opened.catch(sayNotOpened);
		}
	}, [userId]);
}

/**
 * Wipes it too once the server says that Xolace took chat off their account, though they stay
 * signed in, and keeps their chats again if that is lifted.
 */
export function useBanWipe(status: Status | undefined) {
	const mine = useChatGeneration();
	const isOpen = useChatOwner() !== null;
	const banned = status && status.banned === true;
	// biome-ignore lint/plugin/no-unreasoned-effect: deletes or opens the chat database on this phone, as the server's answer says.
	useEffect(() => {
		if (banned && isOpen) {
			closeChats(mine).catch(sayNotWiped);
		} else if (banned === false && !isOpen) {
			reopenChats(mine).catch(sayNotOpened);
		}
	}, [banned, isOpen, mine]);
}
