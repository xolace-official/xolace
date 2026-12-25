import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { toast } from "@/components/shared/toast";
import { threadState } from "../chat-model";
import { COPY } from "../copy";
import type { ThreadScreenData } from "./thread-data";

const PAGE = 30;

export function useThread(id: string): ThreadScreenData {
	const router = useRouter();
	const conversationId = id as Id<"chat_conversations">;
	const status = useQuery(api.chat.reads.status);
	const thread = useQuery(
		api.chat.reads.thread,
		status?.live ? { conversationId } : "skip"
	);
	const items = usePaginatedQuery(
		api.chat.reads.items,
		thread ? { conversationId } : "skip",
		{ initialNumItems: PAGE }
	);
	const send = useMutation(api.chat.messages.send);

	return {
		actions: {
			loadOlder: () => items.loadMore(PAGE),
			openHelp: () => router.push("/crisis-resources"),
			send: async (text) => {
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
