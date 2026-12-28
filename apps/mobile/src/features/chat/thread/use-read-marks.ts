import { useEffect } from "react";
import { useChatGeneration } from "../cache/chat-store";
import { keepRead, type ReadPoint } from "../outbox/unsent";
import { useInFront } from "../use-in-front";

/**
 * Marks the thread read through what they have seen of it, but only while it is in front of
 * someone: not with the app away or locked, nor under another screen or the launch cover
 * (`covered`). `queued`: the server can't be asked now, so it may hear of it much later.
 */
export function useReadMarks(
	{ conversationId, itemId, ordinal }: Partial<ReadPoint>,
	queued: boolean,
	covered: boolean
) {
	const mine = useChatGeneration();
	const inFront = useInFront() && !covered;
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps what has been read for the server, as the thread comes to the front or they see a message in it.
	useEffect(() => {
		if (inFront && conversationId && itemId && ordinal !== undefined) {
			keepRead(mine, { conversationId, itemId, ordinal, queued });
		}
	}, [conversationId, inFront, itemId, mine, ordinal, queued]);
}
