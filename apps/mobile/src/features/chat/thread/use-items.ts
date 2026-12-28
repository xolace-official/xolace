import { api } from "@xolace/backend/api";
import { usePaginatedQuery } from "convex/react";
import { useEffect, useState } from "react";
import { WINDOW } from "../cache/cached";
import { keepChat, useCachedChat } from "../cache/chat-cache";
import { useChatGeneration } from "../cache/chat-store";
import type { Thread } from "../chat-model";
import { placed } from "./place";

const PAGE = 30;
/** Enough new rows to scroll through, so reaching the top again asks for more. */
const ENOUGH = 15;

/**
 * The timeline, a page at a time. A page can come back short, or empty. Nothing would then move
 * for them to scroll, and the list would stop there, so this asks on until some rows show.
 *
 * `live` is the server's conversation, undefined while it can't be asked. Until its first page
 * comes, `shown` is this phone's copy, which that page replaces whole: it is as long. `items` is
 * only ever the server's, so that nothing kept counts as having arrived or been read.
 */
export function useItems(linkId: string, live: Thread | undefined) {
	const conversationId = live?.conversationId;
	const { loadMore, results, status } = usePaginatedQuery(
		api.chat.reads.items,
		conversationId ? { conversationId } : "skip",
		{ initialNumItems: WINDOW }
	);
	const [wanted, setWanted] = useState(ENOUGH);
	const short = status === "CanLoadMore" && results.length < wanted;
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server for the next page when the last one came back short.
	useEffect(() => {
		if (short) {
			loadMore(PAGE);
		}
	}, [loadMore, short]);

	const mine = useChatGeneration();
	const cached = useCachedChat(linkId);
	const waiting = status === "LoadingFirstPage";
	const whole = status === "Exhausted";
	// biome-ignore lint/plugin/no-unreasoned-effect: writes the server's answer to the chat database, for when it can't be asked.
	useEffect(() => {
		if (live && !waiting) {
			keepChat(mine, { items: results, thread: live, whole });
		}
	}, [live, mine, results, waiting, whole]);

	const items = waiting ? undefined : placed(results);
	const shown = items ?? (cached && placed(cached.items));
	const isWhole = items ? whole : (cached?.whole ?? true);
	/** This phone's copy can be from before messages that are still loading. */
	const behind =
		!items && live !== undefined && live.revision !== cached?.thread.revision;
	return {
		cached,
		/** Nobody has written in it, as far as it goes back. False until that is known. */
		empty:
			isWhole &&
			!behind &&
			shown?.every(({ type }) => type !== "message") === true,
		items,
		loading: status === "LoadingMore",
		loadOlder: () => {
			if (status === "CanLoadMore") {
				setWanted(results.length + ENOUGH);
			}
		},
		shown,
		/** `shown` goes back to the start of the chat. */
		whole: isWhole,
	};
}
