import { useState } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import {
	type ChatDb,
	deleteChatDb,
	forgetChatKey,
	lastChatOwner,
	openChatDb,
} from "./chat-db";

/**
 * What this phone keeps of the signed-in person's chats, and whose it is. Screens read it from
 * memory; the encrypted database (`chat-db.ts`) only fills it as the app starts, and follows it.
 * Without the database it still works, for as long as the app runs. It has two parts: a copy of
 * what the server has (`chat-cache.ts`), and what only this phone has (`outbox/unsent.ts`).
 */
interface Part {
	/** Puts what was read in memory, under what has changed since `wait`. */
	fill: () => void;
	/** Reads what earlier runs kept. */
	read: (db: ChatDb, owner: string, mine: number) => Promise<void>;
	reset: () => void;
	save: (db: ChatDb, owner: string, mine: number) => Promise<void>;
	/** Starts to remember what changes, until `fill`. */
	wait: () => void;
}
const parts: Part[] = [];

/**
 * Whose chats these are. Undefined until Clerk has said who is signed in, or, where it can't, the
 * last person's chats have been asked for (`openLastChats`).
 */
const useOwner = create<{ is: string | null | undefined }>(() => ({
	is: undefined,
}));
/** Goes up as the signed-in person changes: what an earlier one was still writing is dropped. */
let generation = 0;
let database: ChatDb | null = null;
/** The database's work so far (`after`). It never rejects. */
let settled: Promise<void> = Promise.resolve();
/** A save that hasn't started yet, which writes whatever changes until it does. */
let saving = false;

/** What earlier runs kept is still being read. */
const useOpening = create(() => false);
export const useChatsOpening = () => useOpening();

/**
 * What a screen or a request writes under: the person it started with, for as long as it is
 * mounted. It must not follow a change of person: until the server takes the new session's token,
 * Convex still gives the last person's answers. The root gate mounts everything anew after that.
 */
export function useChatGeneration(): number {
	const [mine] = useState(() => generation);
	return mine;
}

/** Whose chats this generation writes to, or null once they are someone else's. */
export const ownerOf = (mine: number): string | null =>
	(mine === generation && useOwner.getState().is) || null;

/** Whose chats these are, where the app must ask it is them (the app lock). */
export const useChatOwner = () => useOwner(({ is }) => is ?? null);

/**
 * The person signed in on this phone, or null for none. What is kept of anyone else's chats goes.
 * `opened` rejects when theirs can't be kept past this run, and `wiped` as the wipe does.
 */
export function followChatOwner(userId: string | null) {
	const owner = useOwner.getState().is;
	if (userId === owner) {
		return { opened: settled, wiped: settled };
	}
	const wiped = userId === null || owner ? resetChatLocalData() : settled;
	useOwner.setState({ is: userId });
	return {
		opened: userId === null ? settled : load(userId, generation),
		wiped,
	};
}

/**
 * Opens the chats of the last person signed in on this phone, while Clerk can't load to say who is
 * (an offline cold start). They are the last person's because every sign-out this phone sees
 * deletes them. What it can't see is a session ended from elsewhere: those chats stay readable
 * here until it next connects. The owner accepted that on #1304, with the app lock in front
 * (`saved/`). Once Clerk does say, `followChatOwner` goes on with them or deletes them.
 */
export async function openLastChats(): Promise<void> {
	const last = await lastChatOwner();
	if (last && useOwner.getState().is === undefined) {
		await followChatOwner(last).opened;
	}
}

/**
 * The wipe: every trace of chat on this phone. In memory and the key at once, so an app that
 * closes in the middle leaves nothing for an offline start to open (`openLastChats`), then the
 * database once it is done with what it was doing. Rejects if any of it is still there, which nobody else can open. What later keeps chat data
 * outside `chat.db` is deleted here too.
 */
function resetChatLocalData(): Promise<void> {
	generation += 1;
	useOwner.setState({ is: null });
	useOpening.setState(false, true);
	for (const part of parts) {
		part.reset();
	}
	// The last step deletes it again, and says so if it can't.
	const forgotten = forgetChatKey().catch(() => undefined);
	return after(async () => {
		// Never after the next person has a key of their own.
		await forgotten;
		const open = database;
		database = null;
		try {
			await open?.closeAsync();
		} catch {
			// Deleting it says whether it is still open.
		}
		await deleteChatDb();
	});
}

/** Runs a step once the database is done with those before it, whether or not they failed. */
function after(step: () => Promise<void>): Promise<void> {
	const done = settled.then(step);
	// Never logged: a database error can carry what was being written.
	settled = done.catch(() => undefined);
	return done;
}

function save() {
	if (saving) {
		return;
	}
	saving = true;
	const saved = after(async () => {
		saving = false;
		const db = database;
		const whose = useOwner.getState().is;
		if (db && whose) {
			const mine = generation;
			for (const part of parts) {
				try {
					// biome-ignore lint/performance/noAwaitInLoops: each is a transaction, and a connection has one at a time.
					await part.save(db, whose, mine);
				} catch {
					// On a full disk, say. It doesn't stop the other, and the next change writes it.
				}
			}
		}
	});
	saved.catch(() => undefined);
}

function load(userId: string, mine: number): Promise<void> {
	useOpening.setState(true, true);
	for (const part of parts) {
		part.wait();
	}
	const loaded = after(async () => {
		if (mine !== generation) {
			return;
		}
		try {
			database = await openChatDb(userId, async (db) => {
				await Promise.all(parts.map((part) => part.read(db, userId, mine)));
			});
		} finally {
			if (mine === generation) {
				for (const part of parts) {
					part.fill();
				}
				useOpening.setState(false, true);
			}
		}
	});
	save();
	return loaded;
}

export interface ChatPart<T> {
	/** `next` can run twice: on what is in memory, then on what the database held. */
	change: (mine: number, next: (kept: T) => T) => void;
	/** What is kept, once that of earlier runs has been read. */
	kept: () => Promise<T>;
	now: () => T;
	use: UseBoundStore<StoreApi<T>>;
}

export function chatPart<T extends object>({
	empty,
	read,
	tidy = (kept) => kept,
	write,
}: {
	empty: T;
	read: (db: ChatDb, owner: string) => Promise<T>;
	/** What stays of it after a change. */
	tidy?: (kept: T) => T;
	/** Writes what changed since the database last had it all: the whole of it, or nothing. */
	write: (db: ChatDb, before: T, after: T, owner: string) => Promise<void>;
}): ChatPart<T> {
	const use = create<T>(() => empty);
	/** What changed before the database was read, to do again to what it held. */
	let early: Array<(kept: T) => T> | null = null;
	/** What the database has. Never set for someone who has left while it was read or written. */
	let saved = empty;
	parts.push({
		fill: () => {
			const said = early ?? [];
			early = null;
			use.setState(
				said.reduce((kept, next) => tidy(next(kept)), saved),
				true
			);
		},
		read: async (db, userId, mine) => {
			const kept = await read(db, userId);
			if (mine === generation) {
				saved = kept;
			}
		},
		reset: () => {
			early = null;
			saved = empty;
			use.setState(empty, true);
		},
		save: async (db, userId, mine) => {
			const now = use.getState();
			if (mine === generation && now !== saved) {
				await write(db, saved, now, userId);
				if (mine === generation) {
					saved = now;
				}
			}
		},
		wait: () => {
			early = [];
		},
	});
	return {
		change: (mine, next) => {
			if (!ownerOf(mine)) {
				return;
			}
			early?.push(next);
			const before = use.getState();
			const now = next(before);
			if (now !== before) {
				use.setState(tidy(now), true);
				save();
			}
		},
		kept: () => settled.then(use.getState),
		now: use.getState,
		use,
	};
}
