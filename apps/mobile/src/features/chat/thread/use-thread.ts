import { api } from "@xolace/backend/api";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { toast } from "@/components/shared/toast";
import { threadState } from "../chat-model";
import { COPY } from "../copy";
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
	const send = useMutation(api.chat.messages.send);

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
			items.status === "LoadingFirstPage" ? undefined : items.results
		),
	};
}
