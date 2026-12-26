import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { setStringAsync } from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useLayoutEffect, useRef, useState } from "react";
import { Linking, Platform } from "react-native";
import { toast } from "@/components/shared/toast";
import { announce } from "@/lib/announce";
import {
	useCantReachXolace,
	useOffline,
} from "@/lib/connection/use-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useLocalNow } from "@/lib/day-clock";
import { trackChat } from "../analytics";
import { countOf, threadState } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import { useTyping } from "../use-typing";
import {
	deleteRefused,
	markRefused,
	markSent,
	startSending,
	useOutgoing,
} from "./outgoing";
import { reasonText, refusalOf } from "./refusal";
import type { ThreadScreenData } from "./thread-data";
import type { Reach } from "./timeline/card-row";
import { useArrivals } from "./use-arrivals";
import type { MountedList } from "./use-at-newest";
import { useItems } from "./use-items";
import { useReadMarks } from "./use-read-marks";
import { useTellTyping } from "./use-tell-typing";

function urlFor({ how, number, word }: Reach): string {
	if (how === "call") {
		return `tel:${number}`;
	}
	// iOS takes the message after an `&`, where Android wants a `?`.
	const mark = Platform.OS === "ios" ? "&" : "?";
	return word ? `sms:${number}${mark}body=${word}` : `sms:${number}`;
}

/** `linkId` is whatever the link carried: the server says whether it is a conversation. */
export function useThread(linkId: string, covered = false): ThreadScreenData {
	const router = useRouter();
	const posthog = usePostHog();
	const offline = useOffline();
	const cantReach = useCantReachXolace();
	const status = useQuery(api.chat.reads.status);
	// Asked again each minute, so the composer comes back once a restriction has run out.
	const minute = useQueryNow(MINUTE_MS);
	const answer = useStableQuery(
		api.chat.reads.thread,
		status?.live ? { conversationId: linkId, now: minute } : "skip"
	);
	// `answer` is the last one, kept while chat is off, when the server refuses all the rest.
	const live = (status?.live && answer) || undefined;
	const conversationId = live?.conversationId;
	const { cached, items, loading, loadOlder, shown, whole } = useItems(
		linkId,
		live
	);
	const thread = answer === undefined ? cached?.thread : answer;
	const outgoing = useOutgoing().filter(
		(message) => message.conversationId === thread?.conversationId
	);
	const [list, setList] = useState<MountedList>(null);
	const { through, unseen } = useArrivals(items, loading, outgoing, list);
	useReadMarks(conversationId, through, covered);
	const typing = useTyping(conversationId ? [conversationId] : []);
	const typed = useTellTyping(conversationId);
	const elsewhere = useQuery(
		api.chat.reads.badge,
		conversationId ? { except: conversationId } : "skip"
	);
	const newest = shown?.[0];
	const newestNow = useRef(newest);
	// biome-ignore lint/plugin/no-unreasoned-effect: a send's answer needs what arrived while it was out, not what its own render held.
	useLayoutEffect(() => {
		newestNow.current = newest;
	}, [newest]);
	const sendMessage = useMutation(api.chat.messages.send);
	const now = useLocalNow();

	const send = async (text: string, replaces?: TimelineItem["itemId"]) => {
		if (!thread) {
			return;
		}
		const message = {
			clientId: randomUUID(),
			conversationId: thread.conversationId,
			text,
		};
		startSending(message, newest);
		let receipt: Awaited<ReturnType<typeof sendMessage>>;
		try {
			receipt = await sendMessage({ ...message, replaces });
		} catch (error) {
			const refusal = refusalOf(error);
			if (!markRefused(message.clientId, refusal, newestNow.current)) {
				return;
			}
			announce(COPY.notSent.spoken(reasonText(refusal)));
			trackChat(posthog, "chat_message_not_sent", { reason: refusal.reason });
			return;
		}
		if (markSent(message.clientId, receipt.createdAt)) {
			trackChat(posthog, "chat_message_sent", {
				kind: thread.kind,
				queued_offline: offline,
			});
		}
	};

	return {
		actions: {
			copy: async (text) => {
				await setStringAsync(text);
				toast(COPY.notSent.copied);
			},
			deleteNotSent: deleteRefused,
			loadOlder,
			openHelp: () => router.push("/crisis-resources"),
			reach: async (reach) => {
				try {
					// No `canOpenURL` first: Android 11+ would refuse a line it can open.
					await Linking.openURL(urlFor(reach));
				} catch {
					toast(COPY.card.cant[reach.how]);
				}
			},
			send,
			setList,
			typed,
		},
		state: {
			...threadState(status, thread, shown, outgoing, now, offline),
			cutShort: cantReach && !whole,
			elsewhere: countOf(elsewhere?.unread ?? 0),
			list,
			typing: conversationId !== undefined && typing.has(conversationId),
			unseen,
		},
	};
}
