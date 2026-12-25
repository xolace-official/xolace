import { api } from "@xolace/backend/api";
import {
	insertAtTop,
	useMutation,
	usePaginatedQuery,
	useQuery,
} from "convex/react";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { toast } from "@/components/shared/toast";
import { useLocalNow } from "@/lib/day-clock";
import { threadState } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import type { ThreadScreenData } from "./thread-data";

const PAGE = 30;

/** `linkId` is whatever the link carried: the server says whether it is a conversation. */
export function useThread(linkId: string): ThreadScreenData {
	const router = useRouter();
	const status = useQuery(api.chat.reads.status);
	const thread = useQuery(
		api.chat.reads.thread,
		status?.live ? { conversationId: linkId } : "skip"
	);
	const conversationId = thread?.conversationId;
	const items = usePaginatedQuery(
		api.chat.reads.items,
		conversationId ? { conversationId } : "skip",
		{ initialNumItems: PAGE }
	);
	const [newest] = items.results;
	// Your message shows as it leaves the field; the server's copy takes its place.
	const send = useMutation(api.chat.messages.send).withOptimisticUpdate(
		(store, message) =>
			insertAtTop({
				argsToMatch: { conversationId: message.conversationId },
				item: beingSent(message, newest),
				localQueryStore: store,
				paginatedQuery: api.chat.reads.items,
			})
	);
	const now = useLocalNow();

	return {
		actions: {
			loadOlder: () => items.loadMore(PAGE),
			openHelp: () => router.push("/crisis-resources"),
			send: async (text) => {
				if (!conversationId) {
					return false;
				}
				try {
					await send({ clientId: randomUUID(), conversationId, text });
					return true;
				} catch {
					toast(COPY.composer.sendFailed, { variant: "danger" });
					return false;
				}
			},
		},
		state: threadState(
			status,
			thread,
			items.status === "LoadingFirstPage" ? undefined : items.results,
			now
		),
	};
}

const beingSent = (
	{ clientId, text }: { clientId: string; text: string },
	newest: TimelineItem | undefined
): TimelineItem => ({
	clientId,
	// A phone whose clock is slow must not put it on the day before the newest message.
	createdAt: Math.max(Date.now(), newest?.createdAt ?? 0),
	fallbackText: text,
	itemId: clientId as TimelineItem["itemId"],
	mine: true,
	parts: [{ text, type: "text" }],
	seq: (newest?.seq ?? 0) + 1,
	state: "pending",
	type: "message",
});
