import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useReach } from "@/lib/connection/use-connection";
import { useCachedInbox } from "../cache/chat-cache";
import { chatListState } from "../chat-model";
import { COPY } from "../copy";
import { useReadPointsKept } from "../outbox/unsent";
import { pathsIn } from "../paths";
import { useTyping } from "../use-typing";
import type { ChatListScreenData } from "./chat-list-data";

/** `saved`: only what this phone has, from an offline cold start (`saved/`). */
export function useChatList({ saved = false } = {}): ChatListScreenData {
	const router = useRouter();
	const status = useQuery(api.chat.reads.status, saved ? "skip" : {});
	const paths = pathsIn(saved);
	const reach = useReach();
	const inbox = useQuery(api.chat.reads.inbox, status?.live ? {} : "skip");
	const cached = useCachedInbox();
	const open = (inbox ?? []).filter((row) => row.status === "open");
	const typing = useTyping(open.map((row) => row.conversationId));
	return {
		actions: {
			open: (conversationId) =>
				router.push({
					params: { conversationId },
					pathname: paths.thread,
				}),
			openHelp: () => router.push(paths.help),
		},
		state: {
			...chatListState(status, inbox ?? cached, typing, useReadPointsKept()),
			title: reach === "reachable" ? COPY.title : COPY.connecting,
		},
	};
}
