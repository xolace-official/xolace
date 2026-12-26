import { useState } from "react";
import { create } from "zustand";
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
import {
	deleteChatDb,
	type OpenChatDb,
	openChatDb,
	writeCache,
} from "./chat-db";

/**
 * This phone's copy of the signed-in person's chats: what shows until the server answers. Screens
 * read it from memory; the encrypted database (`chat-db.ts`) only fills it as the app starts, and
 * follows it. Without the database it still works, for as long as the app runs.
 */
const EMPTY: CachedChats = { chats: new Map(), inbox: undefined };
const useCache = create<CachedChats>(() => EMPTY);

/** Whose chats these are. Undefined until Clerk has said who is signed in. */
let owner: string | null | undefined;
/** Goes up as the signed-in person changes: what an earlier one was still writing is dropped. */
let generation = 0;
let database: OpenChatDb | null = null;
type Change = (cache: CachedChats) => CachedChats;
/** What the server said before the database was read, to say again of what it held. */
let early: Change[] | null = null;
/** The database's work so far (`after`). It never rejects. */
let settled: Promise<void> = Promise.resolve();

export const useCachedInbox = () => useCache((cache) => cache.inbox);
export const useCachedChat = (conversationId: string) =>
	useCache((cache) => cache.chats.get(conversationId));
/** The chats kept, once those of earlier runs have been read. */
export const keptChats = () => settled.then(() => useCache.getState().chats);

/**
 * What a screen or a request writes under: the person it started with, for as long as it is
 * mounted. It must not follow a change of person: until the server takes the new session's token,
 * Convex still gives the last person's answers. The root gate mounts everything anew after that.
 */
export function useChatGeneration(): number {
	const [mine] = useState(() => generation);
	return mine;
}

/**
 * The person signed in on this phone, or null for none. The copy of anyone else's chats goes.
 * `opened` rejects when theirs can't be kept past this run, and `wiped` as the wipe does.
 */
export function followChatOwner(userId: string | null) {
	if (userId === owner) {
		return { opened: settled, wiped: settled };
	}
	const wiped = userId === null || owner ? resetChatLocalData() : settled;
	owner = userId;
	return {
		opened: userId === null ? settled : load(userId, generation),
		wiped,
	};
}

/**
 * The wipe: every trace of chat on this phone, in memory at once, then the key and the database.
 * Rejects if any of it is still there, which nobody else can open. What later keeps chat data
 * outside `chat.db` is deleted here too.
 */
function resetChatLocalData(): Promise<void> {
	generation += 1;
	owner = null;
	early = null;
	useCache.setState(EMPTY);
	return after(async () => {
		const open = database;
		database = null;
		try {
			await open?.db.closeAsync();
		} catch {
			// Deleting it says whether it is still open.
		}
		await deleteChatDb();
	});
}

/** The live inbox: a chat it no longer lists leaves the phone. */
export function keepInbox(mine: number, inbox: InboxRow[]) {
	change(mine, (cache) => ({ ...cache, inbox: inbox.map(keptRow) }));
}

/** An open chat as the server has it now. */
export function keepChat(mine: number, chat: Omit<CachedChat, "openedAt">) {
	change(mine, (cache) => put(cache, { ...chat, openedAt: Date.now() }));
}

/** Another answer for a chat that is kept, unless a newer one came first. */
export function replaceChat(mine: number, chat: Omit<CachedChat, "openedAt">) {
	change(mine, (cache) => {
		const now = cache.chats.get(idOf(chat.thread));
		return now && now.thread.revision <= chat.thread.revision
			? put(cache, { ...chat, openedAt: now.openedAt })
			: cache;
	});
}

/** Chat is off: nothing of it shows, now or offline later. It fills again once it is on. */
export function emptyChatCache(mine: number) {
	change(mine, () => EMPTY);
}

const put = (cache: CachedChats, chat: CachedChat): CachedChats => ({
	...cache,
	chats: new Map(cache.chats).set(idOf(chat.thread), {
		...chat,
		items: chat.items.slice(0, WINDOW),
		thread: keptThread(chat.thread),
		whole: chat.whole && chat.items.length <= WINDOW,
	}),
});

function change(mine: number, next: Change) {
	if (mine !== generation || !owner) {
		return;
	}
	early?.push(next);
	const before = useCache.getState();
	const now = next(before);
	if (now !== before) {
		useCache.setState(stillKept(now));
		save();
	}
}

/** Runs a step once the database is done with those before it, whether or not they failed. */
function after(step: () => Promise<void>): Promise<void> {
	const done = settled.then(step);
	// Never logged: a database error can carry what was being written.
	settled = done.catch(() => undefined);
	return done;
}

function save() {
	const saved = after(async () => {
		if (database) {
			const { chats, inbox } = useCache.getState();
			await writeCache(database, { chats, inbox });
			database = { chats, db: database.db, inbox };
		}
	});
	// A full disk, say: the next change writes this one too.
	saved.catch(() => undefined);
}

function load(userId: string, mine: number): Promise<void> {
	const said: Change[] = [];
	early = said;
	const loaded = after(async () => {
		if (mine !== generation) {
			return;
		}
		try {
			database = await openChatDb(userId);
		} finally {
			if (early === said) {
				early = null;
			}
		}
		if (mine === generation) {
			const { chats, inbox } = database;
			useCache.setState(
				said.reduce<CachedChats>((cache, next) => stillKept(next(cache)), {
					chats,
					inbox,
				})
			);
		}
	});
	save();
	return loaded;
}
