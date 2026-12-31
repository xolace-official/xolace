import { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import { type ReactMutation, useMutation, useQuery } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { useEffect } from "react";
import { create } from "zustand";
import { announceAfterHelp } from "@/lib/announce";
import { useConnected } from "@/lib/connection/use-connection";
import { trackChat } from "../analytics";
import { useCachedChats } from "../cache/chat-cache";
import {
	ownerOf,
	useChatGeneration,
	useChatsOpening,
} from "../cache/chat-store";
import { COPY } from "../copy";
import { CHAT_V1_MOUNTED } from "../mounted";
import { replyIsThere } from "../push/reply-notices";
import { reasonText } from "../thread/refusal";
import { afterRefusal } from "./after-refusal";
import { firstOfEach, nextOld, type UnsentMessage, waitingIn } from "./queue";
import {
	dropQuote,
	letGo,
	markFailed,
	markRefused,
	markSent,
	refuseOld,
	useOutboxMessages,
} from "./unsent";

/** With the server now. */
const LEAVING = Number.POSITIVE_INFINITY;
/** The longest it goes without looking at the clock. */
const LOOK_MS = 60 * 60_000;

/**
 * By person and chat, until when it sends nothing more: one message at a time, or the order they
 * were written in is lost. Outside the host, since Convex goes on with a send after it unmounts.
 */
const useHeld = create<ReadonlyMap<string, number>>(() => new Map());
const keyOf = (mine: number, { conversationId }: UnsentMessage) =>
	`${mine} ${conversationId}`;
const hold = (key: string, until: number) =>
	useHeld.setState(new Map(useHeld.getState()).set(key, until), true);

/**
 * Sends what waits in the outbox, in order within each chat, for as long as someone is signed in.
 * Outside `(protected)` messages only wait. There is no second queue: while the phone isn't
 * connected nothing is handed to Convex's client, which would keep it out of reach of the 24
 * hours, and what it already has is waited for.
 */
export function useOutbox(sends = true) {
	const mine = useChatGeneration();
	const posthog = usePostHog();
	const send = useMutation(api.chat.messages.send);
	const live = useQuery(
		api.chat.reads.status,
		CHAT_V1_MOUNTED && sends ? {} : "skip"
	)?.live;
	const connected = useConnected();
	const opening = useChatsOpening();
	const outbox = useOutboxMessages();
	const chats = useCachedChats();
	const held = useHeld();

	// biome-ignore lint/plugin/no-unreasoned-effect: sends to the server what waits on this phone, and looks at the clock again when the next one is due.
	useEffect(() => {
		if (opening) {
			return;
		}
		const until = (message: UnsentMessage) =>
			held.get(keyOf(mine, message)) ?? 0;
		const waiting = waitingIn(outbox);
		const firsts = firstOfEach(waiting);
		const leaving = (message: UnsentMessage) =>
			until(message) === LEAVING && firsts.includes(message);
		const aging = waiting.filter((message) => !leaving(message));
		// The server has it, though the phone never heard so: the app was closed as it was sent.
		const there = [...outbox.values()].flatMap((message) => {
			const item = leaving(message)
				? undefined
				: chats
						.get(message.conversationId)
						?.items.find(({ clientId }) => clientId === message.clientId);
			return item ? [{ clientId: message.clientId, state: item.state }] : [];
		});
		if (there.length > 0) {
			letGo(
				mine,
				there.map(({ clientId }) => clientId)
			);
			for (const { clientId, state } of there) {
				replyIsThere(clientId, state);
			}
			return;
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		// What it changes runs this effect again. Only time going by doesn't.
		const look = () => {
			const now = Date.now();
			if (refuseOld(mine, now, leaving)) {
				return;
			}
			const due = [nextOld(aging)];
			if (sends && live && connected) {
				for (const message of firsts) {
					if (until(message) <= now) {
						deliver(message, { mine, posthog, send });
					} else {
						due.push(until(message));
					}
				}
			}
			const next = Math.min(...due);
			if (next !== LEAVING) {
				timer = setTimeout(look, Math.min(LOOK_MS, Math.max(0, next - now)));
			}
		};
		look();
		return () => clearTimeout(timer);
	}, [
		chats,
		connected,
		held,
		live,
		mine,
		opening,
		outbox,
		posthog,
		send,
		sends,
	]);
}

interface Sender {
	mine: number;
	posthog: Parameters<typeof trackChat>[0];
	send: ReactMutation<typeof api.chat.messages.send>;
}

async function deliver(
	message: UnsentMessage,
	{ mine, posthog, send }: Sender
) {
	const { clientId, conversationId, kind, queuedOffline, text } = message;
	const clerkUserId = ownerOf(mine);
	if (!clerkUserId) {
		// Someone else has signed in since, and this is theirs. The host mounted for them sends it.
		return;
	}
	const key = keyOf(mine, message);
	hold(key, LEAVING);
	try {
		const receipt = await send({
			clerkUserId,
			clientId,
			conversationId,
			quoteOf: message.quoteOf,
			replaces: message.replaces,
			text,
		});
		replyIsThere(clientId, receipt.state);
		if (markSent(mine, clientId, receipt.createdAt)) {
			trackChat(posthog, "chat_message_sent", {
				kind,
				queued_offline: queuedOffline,
			});
		}
		hold(key, 0);
	} catch (error) {
		const after = afterRefusal(error, message);
		if ("wait" in after) {
			if (after.failed) {
				markFailed(mine, clientId);
			}
			hold(key, Date.now() + after.wait);
			return;
		}
		if ("unquoted" in after) {
			dropQuote(mine, clientId);
		} else if ("gone" in after) {
			// Kept until then, for them to copy if they have the chat open.
			markRefused(mine, clientId, { reason: ERROR_CODES.chatEnded });
		} else if (markRefused(mine, clientId, after.refusal)) {
			const { reason } = after.refusal;
			announceAfterHelp(COPY.notSent.spoken(reasonText(after.refusal)));
			trackChat(posthog, "chat_message_not_sent", { reason });
		}
		hold(key, 0);
	}
}
