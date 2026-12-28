import { api } from "@xolace/backend/api";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";

/**
 * What they gave a chat's Xolacer, and whether the sheet should rise by itself: null where they
 * can't rate it. Asked again each hour, since the sheet keeps away for a day after a crisis card.
 */
export function useMyRating(conversationId: string | undefined) {
	const now = useQueryNow(HOUR_MS);
	const answer = useStableQuery(
		api.xolacers.ratings.mine,
		conversationId ? { conversationId, now } : "skip"
	);
	return conversationId ? answer : undefined;
}
