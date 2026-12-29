import { useFocusEffect, usePathname } from "expo-router";
import { useCallback, useEffect } from "react";
import { LANDING } from "@/lib/landing";
import { sendRoute } from "@/lib/navigation-gate";
import { isStillHere, useChatGeneration } from "../cache/chat-store";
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

/**
 * Not in the hook below: the React Compiler takes a module's variable for a constant, and would
 * read `place` again after it is emptied.
 */
function takePlace() {
	const last = place;
	place = null;
	return last;
}

/**
 * For the signed-in app: opens what was open, if it was this person's, after any app lock. It waits
 * for Today, because the first screen's `dismissTo` takes away anything opened before it. Someone a
 * link took elsewhere stays there. After a ban found meanwhile the same chat says so, with what
 * they hadn't sent in it.
 */
export function useReopen() {
	const pathname = usePathname();
	// biome-ignore lint/plugin/no-unreasoned-effect: opens a route once the signed-in app shows its first one.
	useEffect(() => {
		if (pathname === "/" || pathname.startsWith("/saved-chats")) {
			return;
		}
		const last = takePlace();
		if (!(last && isStillHere(last.mine)) || pathname !== LANDING) {
			return;
		}
		sendRoute(
			last.conversationId
				? {
						action: "push",
						href: {
							params: { conversationId: last.conversationId, reopened: "1" },
							pathname: pathsIn(false).thread,
						},
					}
				: { action: "dismissTo", href: "/connect" }
		);
	}, [pathname]);
}
