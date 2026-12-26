import { useFocusEffect } from "expo-router";
import { useCallback, useEffect } from "react";
import { sendRoute } from "@/lib/navigation-gate";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { pathsIn } from "../paths";

/**
 * Where they are in their saved chats. The root gate closes those as Xolace comes back, maybe in
 * the middle of a word, so the same chat opens again once they are signed in.
 */
let place: { conversationId?: string; mine: number } | null = null;

/** The list has no `conversationId`. Null is outside their chats. */
export function useSavedPlace(at: { conversationId?: string } | null) {
	const mine = useChatGeneration();
	const inChats = at !== null;
	const conversationId = at?.conversationId;
	useFocusEffect(
		// biome-ignore lint/plugin/no-manual-memo: useFocusEffect runs again when its callback changes.
		useCallback(() => {
			place = inChats ? { conversationId, mine } : null;
		}, [conversationId, inChats, mine])
	);
}

/** For the signed-in app: opens what was open, if it was this person's, after any app lock. */
export function useReopen() {
	// biome-ignore lint/plugin/no-unreasoned-effect: opens a route as the signed-in app first mounts.
	useEffect(() => {
		const last = place;
		place = null;
		if (!(last && ownerOf(last.mine))) {
			return;
		}
		sendRoute(
			last.conversationId
				? {
						action: "push",
						href: {
							params: { conversationId: last.conversationId },
							pathname: pathsIn(false).thread,
						},
					}
				: { action: "navigate", href: "/connect" }
		);
	}, []);
}
