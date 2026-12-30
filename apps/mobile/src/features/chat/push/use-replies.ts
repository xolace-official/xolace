import { useEffect, useState } from "react";
import { useAppActive } from "@/components/shared/use-app-active";
import {
	dropReplies,
	onReplyEnded,
	repliesLeftBy,
	type WrittenReply,
} from "@/modules/chat-push";
import { cachedNow } from "../cache/chat-cache";
import {
	ownerOf,
	useChatGeneration,
	useChatsOpening,
} from "../cache/chat-store";
import type { Thread } from "../chat-model";
import { CHAT_V1_MOUNTED } from "../mounted";
import { hasMessage, isMessageKept, queueMessage } from "../outbox/unsent";
import { useReplyNotices } from "./reply-notices";
import { useReplyPlaces } from "./use-reply-places";

/**
 * Takes over the replies written on a notification that Xolace isn't known to have: from here on
 * each is a message like any other in the outbox, under the key it was sent with, which says in the
 * chat if it can't be sent. It looks as the app starts, comes to the front, and hears that one
 * ended, but only in front of them: their words don't go out later without them there to see it.
 */
export function useReplies() {
	useReplyNotices();
	useReplyPlaces();
	const mine = useChatGeneration();
	const opening = useChatsOpening();
	const active = useAppActive();
	const [ended, setEnded] = useState(0);

	// biome-ignore lint/plugin/no-unreasoned-effect: hears from the phone's push code.
	useEffect(() => onReplyEnded(() => setEnded((times) => times + 1)), []);

	// biome-ignore lint/plugin/no-unreasoned-effect: takes what the phone's push code left on disk.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `ended` says when to look again.
	useEffect(() => {
		if (CHAT_V1_MOUNTED && active && !opening) {
			// Never logged: it can carry what they wrote.
			takeReplies(mine).catch(() => undefined);
		}
	}, [active, ended, mine, opening]);
}

/** By `clientId`, those taken in this run: one that has left the outbox since is sent, or deleted. */
const taken = new Set<string>();

async function takeReplies(mine: number): Promise<void> {
	const owner = ownerOf(mine);
	if (!owner) {
		return;
	}
	const left = repliesLeftBy(owner);
	for (const reply of left) {
		if (!(taken.has(reply.clientId) || hasMessage(reply.clientId))) {
			taken.add(reply.clientId);
			queueMessage(mine, asMessage(reply));
		}
	}
	const kept = await Promise.all(
		left.map(({ clientId }) => isMessageKept(clientId))
	);
	dropReplies(left.filter((_, n) => kept[n]).map(({ clientId }) => clientId));
}

function asMessage({
	clientId,
	conversationId,
	text,
	writtenAt,
}: WrittenReply) {
	const id = conversationId as Thread["conversationId"];
	const chat = cachedNow().inbox?.find((row) => row.conversationId === id);
	return {
		clientId,
		conversationId: id,
		kind: chat?.kind ?? ("xolacer_chat" as const),
		queuedOffline: false,
		text,
		unplaced: true,
		writtenAt,
	};
}
