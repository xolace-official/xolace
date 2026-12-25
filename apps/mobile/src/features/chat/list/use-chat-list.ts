import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { chatListState } from "../chat-model";
import type { ChatListScreenData } from "./chat-list-data";

export function useChatList(): ChatListScreenData {
	const router = useRouter();
	const status = useQuery(api.chat.reads.status);
	const inbox = useQuery(api.chat.reads.inbox, status?.live ? {} : "skip");
	return {
		actions: {
			open: (conversationId) =>
				router.push({
					params: { conversationId },
					pathname: "/chat/[conversationId]",
				}),
			openHelp: () => router.push("/crisis-resources"),
		},
		state: chatListState(status, inbox),
	};
}
