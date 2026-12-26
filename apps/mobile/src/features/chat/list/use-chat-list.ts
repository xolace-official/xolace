import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useCachedInbox } from "../cache/chat-cache";
import { chatListState } from "../chat-model";
import { useReadPointsKept } from "../outbox/unsent";
import { useTyping } from "../use-typing";
import type { ChatListScreenData } from "./chat-list-data";

export function useChatList(): ChatListScreenData {
	const router = useRouter();
	const status = useQuery(api.chat.reads.status);
	const inbox = useQuery(api.chat.reads.inbox, status?.live ? {} : "skip");
	const cached = useCachedInbox();
	const open = (inbox ?? []).filter((row) => row.status === "open");
	const typing = useTyping(open.map((row) => row.conversationId));
	return {
		actions: {
			open: (conversationId) =>
				router.push({
					params: { conversationId },
					pathname: "/chat/[conversationId]",
				}),
			openHelp: () => router.push("/crisis-resources"),
		},
		state: chatListState(status, inbox ?? cached, typing, useReadPointsKept()),
	};
}
