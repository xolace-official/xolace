import { api } from "@xolace/backend/api";
import {
	type ConvexReactClient,
	useConvex,
	useQueries,
	useQuery,
} from "convex/react";
import { useEffect } from "react";
import { clearChatFromTray } from "@/lib/notification-tray";
import { type InboxRow, isOn } from "../chat-model";
import { CHAT_V1_MOUNTED } from "../mounted";
import { isBehind, WINDOW } from "./cached";
import {
	emptyChatCache,
	keepInbox,
	keptChats,
	replaceChat,
} from "./chat-cache";
import { useChatGeneration } from "./chat-store";
import { useBanWipe } from "./use-chat-local-data";
import { useForgetGone } from "./use-forget-gone";
import { useReadElsewhere } from "./use-read-elsewhere";

// useQueries hands back a refusal as an Error instead of throwing it: this runs outside
// every screen, and the server refuses for a moment while someone signs out.
const INBOX = { inbox: { args: {}, query: api.chat.reads.inbox } };
const NONE = {};

/**
 * Keeps this phone's copy of the chats up to date with the live inbox, whatever screen is open: a
 * chat that has moved on since it was kept is fetched again, whole.
 */
export function useCatchUp() {
	const mine = useChatGeneration();
	const convex = useConvex();
	const status = useQuery(api.chat.reads.status, CHAT_V1_MOUNTED ? {} : "skip");
	useBanWipe(status);
	const live = isOn(status);
	const inbox: InboxRow[] | Error | undefined = useQueries(
		live ? INBOX : NONE
	).inbox;
	const known = live && !(inbox instanceof Error) ? inbox : undefined;
	useForgetGone(known);
	useReadElsewhere(known);
	// biome-ignore lint/plugin/no-unreasoned-effect: writes the server's answers to the chat database and the phone's tray, and asks for the chats that are behind.
	useEffect(() => {
		if (live === false) {
			emptyChatCache(mine);
			clearChatFromTray();
		}
		if (!live || inbox === undefined || inbox instanceof Error) {
			return;
		}
		keepInbox(mine, inbox);
		catchUp(convex, mine, inbox).catch(() => undefined);
	}, [convex, inbox, live, mine]);
}

/** One that fails is still behind, so the inbox's next answer asks for it again. */
async function catchUp(
	convex: ConvexReactClient,
	mine: number,
	inbox: InboxRow[]
) {
	// By then the open thread, which hears of it as this does, has kept its own copy.
	const kept = await keptChats();
	const behind = inbox.filter((row) => {
		const chat = kept.get(row.conversationId);
		return chat && isBehind(chat, row);
	});
	await Promise.allSettled(
		behind.map((row) => refetch(convex, mine, row.conversationId))
	);
}

async function refetch(
	convex: ConvexReactClient,
	mine: number,
	conversationId: InboxRow["conversationId"]
) {
	// First, so that what comes between the two only makes the copy look older than it is.
	const thread = await convex.query(api.chat.reads.thread, { conversationId });
	const { isDone, page } = await convex.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: WINDOW },
	});
	if (thread) {
		replaceChat(mine, { items: page, thread, whole: isDone });
	}
}
