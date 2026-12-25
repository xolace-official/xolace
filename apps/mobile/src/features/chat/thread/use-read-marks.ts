import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect } from "react";
import { useAppActive } from "@/components/shared/use-app-active";
import { useNavigationHeld } from "@/lib/navigation-gate";
import { readThrough } from "../chat-model";
import type { TimelineItem } from "../item-text";

/**
 * Marks the thread read as it opens, and again for each message that arrives, but only while
 * it is in front of someone: not with the app away or locked, nor under another screen or the
 * launch cover (`covered`).
 */
export function useReadMarks(
	conversationId: Id<"chat_conversations"> | undefined,
	items: TimelineItem[] | undefined,
	covered: boolean
) {
	const markRead = useMutation(api.chat.reads.markRead);
	const focused = useIsFocused();
	const foreground = useAppActive();
	const locked = useNavigationHeld();
	const inFront = focused && foreground && !(locked || covered);
	const throughItemId = readThrough(items ?? []);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server what has been read, as the thread comes to the front or a message arrives in it.
	useEffect(() => {
		if (inFront && conversationId && throughItemId) {
			// The next message, or opening the thread again, marks it.
			markRead({ conversationId, throughItemId }).catch(() => undefined);
		}
	}, [conversationId, inFront, markRead, throughItemId]);
}
