import { useState } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { clearChatFromTray } from "@/lib/notification-tray";
import { wipeReplies } from "@/modules/chat-push";
import { forgetCredential, takeUpCredential } from "../push/credential";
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
	/** `stays`: the person is still here (`closeChats`). */
	reset: (stays: boolean) => void;
	save: (db: ChatDb, owner: string, mine: number) => Promise<void>;
	/** Starts to remember what changes, until `fill`. */
	wait: () => void;
}
const parts: Part[] = [];

/**
 * Whose chats these are. Undefined until Clerk has said who is signed in, or, where it can't, the
 * last person's chats have been asked for (`openLastChats`). `closed`: Xolace took chat off their
 * account, so nothing is kept of it (`closeChats`).
 */
const useOwner = create<{ closed: boolean; is: string | null | undefined }>(
	() => ({ closed: false, is: undefined })
);
/**
 * Goes up with each wipe: what was still being written before it is dropped. `first` is where the
 * person here now started, whose chats can be closed and open again under them.
 */
const useGenerations = create(() => ({ first: 0, now: 0 }));
const generation = () => useGenerations.getState().now;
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
 * Nothing does after a ban is lifted, so it does follow that.
 */
export function useChatGeneration(): number {
	const [mounted] = useState(generation);
	return useGenerations(({ first, now }) => (mounted < first ? mounted : now));
}

/** Whose chats this generation writes to, or null once they are someone else's. */
export const ownerOf = (mine: number): string | null =>
	(mine === generation() && ownerIn(useOwner.getState())) || null;
const ownerIn = ({ closed, is }: ReturnType<typeof useOwner.getState>) =>
	closed ? null : (is ?? null);

/** Whether that person is still the one here, though their chats may be closed (`closeChats`). */
export const isStillHere = (mine: number): boolean =>
	mine >= useGenerations.getState().first;

/** Whose chats these are, where the app must ask it is them (the app lock). */
export const useChatOwner = () => useOwner(ownerIn);

/**
 * The person signed in on this phone, or null for none. What is kept of anyone else's chats goes.
 * `opened` rejects when theirs can't be kept past this run, and `wiped` as the wipe does.
 */
export function followChatOwner(userId: string | null) {
	const owner = useOwner.getState().is;
	if (userId === owner) {
		return { opened: settled, wiped: settled };
	}
	const wiped = userId === null || owner ? resetChatLocalData(false) : settled;
	useOwner.setState({ is: userId });
	return {
		opened: userId === null ? settled : load(userId, generation()),
		wiped,
	};
}

/**
 * Xolace took chat off this person's account (a ban): the wipe, though they stay signed in. It goes
 * with what they hadn't sent. Rejects as the wipe does.
 */
export const closeChats = (mine: number): Promise<void> =>
	ownerOf(mine) ? resetChatLocalData(true) : settled;

/** The ban was lifted: their chats are kept again, from nothing. Rejects as `opened` does. */
export function reopenChats(mine: number): Promise<void> {
	const { closed, is } = useOwner.getState();
	if (!(closed && is) || mine !== generation()) {
		return settled;
	}
	useOwner.setState({ closed: false });
	return load(is, mine);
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
 * database once it is done with what it was doing. Rejects if any of it is still there, which
 * nobody else can open. What later keeps chat data outside `chat.db` is deleted here too. `stays`:
 * the person does (`closeChats`).
 */
function resetChatLocalData(stays: boolean): Promise<void> {
	const { first, now } = useGenerations.getState();
	const next = now + 1;
	useOwner.setState(stays ? { closed: true } : { closed: false, is: null });
	useGenerations.setState({ first: stays ? first : next, now: next });
	useOpening.setState(false, true);
	clearChatFromTray();
	wipeReplies();
	for (const part of parts) {
		part.reset(stays);
	}
	// Until it is gone a message can still be shown to them, and a reply written: both go once more.
	const credentialGone = forgetCredential().finally(() => {
		clearChatFromTray();
		wipeReplies();
	});
	credentialGone.catch(() => undefined);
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
		// Not deleted again, or it could be the next person's.
		await credentialGone;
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
			const mine = generation();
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
		if (mine !== generation()) {
			return;
		}
		try {
			database = await openChatDb(userId, async (db) => {
				await Promise.all(parts.map((part) => part.read(db, userId, mine)));
			});
		} finally {
			if (mine === generation()) {
				for (const part of parts) {
					part.fill();
				}
				useOpening.setState(false, true);
			}
		}
	});
	save();
	// While the key store gives nothing out, nor does it to the push code.
	takeUpCredential(userId).catch(() => undefined);
	return loaded;
}

export interface ChatPart<T> {
	/** `next` can run twice: on what is in memory, then on what the database held. */
	change: (mine: number, next: (kept: T) => T) => void;
	/** What is kept, once that of earlier runs has been read. */
	kept: () => Promise<T>;
	now: () => T;
	/** What the database has of it, once it is done with what was asked of it. */
	saved: () => Promise<T>;
	use: UseBoundStore<StoreApi<T>>;
}

export function chatPart<T extends object>({
	closing,
	empty,
	read,
	tidy = (kept) => kept,
	write,
}: {
	/** What stays of it in memory once their chats are closed. Nothing, unless this says so. */
	closing?: (kept: T) => T;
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
			if (mine === generation()) {
				saved = kept;
			}
		},
		reset: (stays) => {
			early = null;
			saved = empty;
			use.setState((kept) => (stays && closing ? closing(kept) : empty), true);
		},
		save: async (db, userId, mine) => {
			const now = use.getState();
			if (mine === generation() && now !== saved) {
				await write(db, saved, now, userId);
				if (mine === generation()) {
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
		saved: () => settled.then(() => saved),
		use,
	};
}
