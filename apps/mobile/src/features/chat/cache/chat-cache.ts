import type { InboxRow } from "../chat-model";
import {
	type CachedChat,
	type CachedChats,
	idOf,
	keptRow,
	keptThread,
	stillKept,
	WINDOW,
} from "./cached";
import { readCache, writeCache } from "./cached-db";
import { chatPart } from "./chat-store";

/** This phone's copy of what the server has: what shows until the server answers. */
const EMPTY: CachedChats = { chats: new Map(), inbox: undefined };
const cache = chatPart<CachedChats>({
	empty: EMPTY,
	read: readCache,
	tidy: stillKept,
	write: writeCache,
});

export const useCachedInbox = () => cache.use(({ inbox }) => inbox);
export const useCachedChat = (conversationId: string) =>
	cache.use(({ chats }) => chats.get(conversationId));
export const useCachedChats = () => cache.use(({ chats }) => chats);
/** The chats kept, once those of earlier runs have been read. */
export const keptChats = () => cache.kept().then(({ chats }) => chats);
export const cachedNow = cache.now;

/** The live inbox: a chat it no longer lists leaves the phone. */
export function keepInbox(mine: number, inbox: InboxRow[]) {
	cache.change(mine, (kept) => ({ ...kept, inbox: inbox.map(keptRow) }));
}

/** An open chat as the server has it now. */
export function keepChat(mine: number, chat: Omit<CachedChat, "openedAt">) {
	cache.change(mine, (kept) => put(kept, { ...chat, openedAt: Date.now() }));
}

/** Another answer for a chat that is kept, unless a newer one came first. */
export function replaceChat(mine: number, chat: Omit<CachedChat, "openedAt">) {
	cache.change(mine, (kept) => {
		const now = kept.chats.get(idOf(chat.thread));
		return now && now.thread.revision <= chat.thread.revision
			? put(kept, { ...chat, openedAt: now.openedAt })
			: kept;
	});
}

/**
 * Chat is off: no copy shows, now or offline later. It fills again once it is on. What they wrote
 * stays (`outbox/unsent.ts`).
 */
export function emptyChatCache(mine: number) {
	cache.change(mine, () => EMPTY);
}

const put = (kept: CachedChats, chat: CachedChat): CachedChats => ({
	...kept,
	chats: new Map(kept.chats).set(idOf(chat.thread), {
		...chat,
		items: chat.items.slice(0, WINDOW),
		thread: keptThread(chat.thread),
		whole: chat.whole && chat.items.length <= WINDOW,
	}),
});
