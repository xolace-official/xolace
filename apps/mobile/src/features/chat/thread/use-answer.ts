import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useStableQuery } from "@/lib/convex/use-stable-query";

/**
 * The chat as the server last gave it: null for one that isn't theirs, undefined before the first
 * answer. `minute` moves on, so that the composer comes back once a restriction has run out.
 *
 * While a new minute is asked for, what is shown is still the last one's, so that alone would miss
 * a chat being taken then. Asked without the minute too, the server says so in the same moment as
 * it refuses the rest of the chat. So nothing goes on asking for it, which would be thrown.
 */
export function useAnswer(linkId: string, live: boolean, minute: number) {
	const lately = useStableQuery(
		api.chat.reads.thread,
		live ? { conversationId: linkId, now: minute } : "skip"
	);
	const now = useQuery(
		api.chat.reads.thread,
		live ? { conversationId: linkId } : "skip"
	);
	return now === null ? null : lately;
}
