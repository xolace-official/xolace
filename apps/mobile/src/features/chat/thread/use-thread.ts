import { api } from "@xolace/backend/api";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { setStringAsync } from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useLayoutEffect, useRef } from "react";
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
	deleteRefused,
	markRefused,
	markSent,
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
	const [newest] = items.results;
	const newestNow = useRef(newest);
	// biome-ignore lint/plugin/no-unreasoned-effect: a send's answer needs what arrived while it was out, not what its own render held.
	useLayoutEffect(() => {
		newestNow.current = newest;
	}, [newest]);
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
		startSending(message, newest);
		let receipt: Awaited<ReturnType<typeof sendMessage>>;
		try {
			receipt = await sendMessage(message);
		} catch (error) {
			const refusal = refusalOf(error);
			if (!markRefused(message.clientId, refusal, newestNow.current)) {
				return false;
			}
			announce(COPY.notSent.spoken(reasonText(refusal)));
			trackChat(posthog, "chat_message_not_sent", { reason: refusal.reason });
			return false;
		}
		if (!markSent(message.clientId, receipt.seq)) {
			return false;
		}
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
			deleteNotSent: deleteRefused,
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
