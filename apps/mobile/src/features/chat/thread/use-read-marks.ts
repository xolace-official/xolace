import { useEffect } from "react";
import { useChatGeneration } from "../cache/chat-store";
import { keepRead, type ReadPoint } from "../outbox/unsent";
import { useInFront } from "../use-in-front";

/**
 * Marks the thread read through what they have seen of it, but only while it is in front of
 * someone: not with the app away or locked, nor under another screen or the launch cover
 * (`covered`). `queued`: the server can't be asked now, so it may hear of it much later. `card`: the
 * newest card they have seen. It has no `ordinal` to read through, but it marks the chat unread, and
 * reading as far again takes that away.
 */
export function useReadMarks(
	{
		card,
		conversationId,
		itemId,
		ordinal,
	}: Partial<ReadPoint> & { card?: ReadPoint["itemId"] },
	queued: boolean,
	covered: boolean
) {
	const mine = useChatGeneration();
	const inFront = useInFront() && !covered;
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps what has been read for the server, as the thread comes to the front or they see a message in it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: card is a trigger: they have read no further, but the chat has been marked unread since.
	useEffect(() => {
		if (inFront && conversationId && itemId && ordinal !== undefined) {
			keepRead(mine, { conversationId, itemId, ordinal, queued });
		}
	}, [card, conversationId, inFront, itemId, mine, ordinal, queued]);
}
