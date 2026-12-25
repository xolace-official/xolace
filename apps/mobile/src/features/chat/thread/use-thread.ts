import { api } from "@xolace/backend/api";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { setStringAsync } from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { toast } from "@/components/shared/toast";
import { announce } from "@/lib/announce";
import { useOffline } from "@/lib/connection/use-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useLocalNow } from "@/lib/day-clock";
import { trackChat } from "../analytics";
import { threadState } from "../chat-model";
import { COPY } from "../copy";
import {
	dropOutgoing,
	markRefused,
	startSending,
	useOutgoing,
} from "./outgoing";
import { reasonText, refusalOf } from "./refusal";
import type { ThreadScreenData } from "./thread-data";

const PAGE = 30;

/** `linkId` is whatever the link carried: the server says whether it is a conversation. */
export function useThread(linkId: string): ThreadScreenData {
	const router = useRouter();
	const posthog = usePostHog();
	const offline = useOffline();
	const status = useQuery(api.chat.reads.status);
	// Asked again each minute, so the composer comes back once a restriction has run out.
	const minute = useQueryNow(MINUTE_MS);
	const thread = useStableQuery(
		api.chat.reads.thread,
		status?.live ? { conversationId: linkId, now: minute } : "skip"
	);
	const conversationId = thread?.conversationId;
	const items = usePaginatedQuery(
		api.chat.reads.items,
		conversationId ? { conversationId } : "skip",
		{ initialNumItems: PAGE }
	);
	const outgoing = useOutgoing().filter(
		(message) => message.conversationId === conversationId
	);
	const sendMessage = useMutation(api.chat.messages.send);
	const now = useLocalNow();

	const send = async (text: string) => {
		if (!thread) {
			return false;
		}
		const message = {
			clientId: randomUUID(),
			conversationId: thread.conversationId,
			text,
		};
		startSending(message, items.results[0]);
		try {
			await sendMessage(message);
		} catch (error) {
			const refusal = refusalOf(error);
			markRefused(message.clientId, refusal);
			announce(COPY.notSent.spoken(reasonText(refusal)));
			trackChat(posthog, "chat_message_not_sent", { reason: refusal.reason });
			return false;
		}
		dropOutgoing(message.clientId);
		trackChat(posthog, "chat_message_sent", {
			kind: thread.kind,
			queued_offline: offline,
		});
		return true;
	};

	return {
		actions: {
			copy: async (text) => {
				await setStringAsync(text);
				toast(COPY.notSent.copied);
			},
			deleteNotSent: dropOutgoing,
			loadOlder: () => items.loadMore(PAGE),
			openHelp: () => router.push("/crisis-resources"),
			send,
		},
		state: threadState(
			status,
			thread,
			items.status === "LoadingFirstPage" ? undefined : items.results,
			outgoing,
			now
		),
	};
}
