import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { usePaginatedQuery } from "convex/react";
import { useEffect, useState } from "react";
import { placed } from "./place";

const PAGE = 30;
/** Enough new rows to scroll through, so reaching the top again asks for more. */
const ENOUGH = 15;

/**
 * The timeline, a page at a time. A page can come back short, or empty. Nothing would then move
 * for them to scroll, and the list would stop there, so this asks on until some rows show.
 */
export function useItems(conversationId: Id<"chat_conversations"> | undefined) {
	const { loadMore, results, status } = usePaginatedQuery(
		api.chat.reads.items,
		conversationId ? { conversationId } : "skip",
		{ initialNumItems: PAGE }
	);
	const [wanted, setWanted] = useState(ENOUGH);
	const short = status === "CanLoadMore" && results.length < wanted;
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server for the next page when the last one came back short.
	useEffect(() => {
		if (short) {
			loadMore(PAGE);
		}
	}, [loadMore, short]);
	return {
		items: status === "LoadingFirstPage" ? undefined : placed(results),
		loading: status === "LoadingMore",
		loadOlder: () => {
			if (status === "CanLoadMore") {
				setWanted(results.length + ENOUGH);
			}
		},
	};
}
