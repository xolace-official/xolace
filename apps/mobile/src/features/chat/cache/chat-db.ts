import { getRandomBytes } from "expo-crypto";
import { File } from "expo-file-system";
import {
	AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
	deleteItemAsync,
	getItemAsync,
	setItemAsync,
} from "expo-secure-store";
import {
	defaultDatabaseDirectory,
	deleteDatabaseAsync,
	openDatabaseAsync,
	type SQLiteDatabase,
} from "expo-sqlite";
import { Platform } from "react-native";
import type { CachedChats } from "./cached";

const NAME = "chat.db";
/** In SecureStore: the database's key, and the Clerk user whose chats it opens. */
const LOCK = "xolace.chat-db";
const KEY_BYTES = 32;
/**
 * Raise it when what is kept changes shape: a cache of another version is emptied, and filled
 * again from the server. Only the cache's own tables go by it.
 */
const CACHE_VERSION = 1;

interface Lock {
	key: string;
	owner: string;
}

export interface OpenChatDb extends CachedChats {
	db: SQLiteDatabase;
}

/**
 * This person's chat database and what it holds: a new, empty one when there is none, its key is
 * gone, it is damaged, or it is someone else's. Its errors can carry SQL and paths: never log one.
 */
export async function openChatDb(owner: string): Promise<OpenChatDb> {
	const lock = await readLock();
	if (lock?.owner === owner) {
		try {
			return await unlock(lock.key);
		} catch {
			// Damaged: the server has it all.
		}
	}
	await deleteChatDb();
	const key = Array.from(getRandomBytes(KEY_BYTES), (byte) =>
		byte.toString(16).padStart(2, "0")
	).join("");
	await setItemAsync(LOCK, JSON.stringify({ key, owner } satisfies Lock), {
		keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
	});
	return unlock(key);
}

/**
 * Deletes the key, then the database, which nothing can open once the key is gone: a wipe cut
 * short there leaves nothing to read. Close the database first.
 */
export async function deleteChatDb(): Promise<void> {
	const [key] = await Promise.allSettled([deleteItemAsync(LOCK)]);
	await deleteDatabaseAsync(NAME).catch(() => undefined);
	const file = new File(`file://${defaultDatabaseDirectory}`, NAME);
	if (key.status === "rejected" || file.exists) {
		throw new Error("The chat database or its key could not be deleted");
	}
}

async function readLock(): Promise<Lock | null> {
	let saved: string | null;
	try {
		saved = await getItemAsync(LOCK);
	} catch (error) {
		// iOS refuses until the phone is first unlocked after a restart: the key is still good.
		// Android can't run the app that early, so there the key is lost.
		if (Platform.OS === "ios") {
			throw error;
		}
		return null;
	}
	return saved === null ? null : lockOf(saved);
}

function lockOf(saved: string): Lock | null {
	try {
		const lock: unknown = JSON.parse(saved);
		return isLock(lock) ? lock : null;
	} catch {
		return null;
	}
}

const isLock = (value: unknown): value is Lock =>
	typeof value === "object" &&
	value !== null &&
	"key" in value &&
	typeof value.key === "string" &&
	"owner" in value &&
	typeof value.owner === "string";

async function unlock(key: string): Promise<OpenChatDb> {
	// Its own connection: a shared one is also handed to Expo's dev tools.
	const db = await openDatabaseAsync(NAME, { useNewConnection: true });
	try {
		await db.execAsync(`PRAGMA key = "x'${key}'"`);
		// A build without SQLCipher ignores the key, and would write the chats in the clear.
		if (!(await db.getFirstAsync("PRAGMA cipher_version"))) {
			throw new Error("This build has no SQLCipher");
		}
		await prepareCache(db);
		return { db, ...(await readCache(db)) };
	} catch (error) {
		await db.closeAsync();
		throw error;
	}
}

async function prepareCache(db: SQLiteDatabase) {
	const version = await db.getFirstAsync<{ user_version: number }>(
		"PRAGMA user_version"
	);
	if (version?.user_version === CACHE_VERSION) {
		return;
	}
	await db.execAsync(`
		BEGIN;
		DROP TABLE IF EXISTS cached_inbox;
		DROP TABLE IF EXISTS cached_chats;
		CREATE TABLE cached_inbox (one INTEGER PRIMARY KEY CHECK (one = 1), rows TEXT NOT NULL);
		CREATE TABLE cached_chats (conversation_id TEXT PRIMARY KEY, chat TEXT NOT NULL);
		PRAGMA user_version = ${CACHE_VERSION};
		COMMIT;
	`);
}

async function readCache(db: SQLiteDatabase): Promise<CachedChats> {
	const inbox = await db.getFirstAsync<{ rows: string }>(
		"SELECT rows FROM cached_inbox"
	);
	const chats = await db.getAllAsync<{ chat: string; conversation_id: string }>(
		"SELECT conversation_id, chat FROM cached_chats"
	);
	return {
		chats: Object.fromEntries(
			chats.map(({ chat, conversation_id }) => [
				conversation_id,
				JSON.parse(chat),
			])
		),
		inbox: inbox ? JSON.parse(inbox.rows) : undefined,
	};
}

/** Writes what changed since the database last had it all. */
export async function writeCache(
	{ db, ...before }: OpenChatDb,
	after: CachedChats
): Promise<void> {
	if (after.inbox !== before.inbox) {
		await (after.inbox
			? db.runAsync(
					"INSERT OR REPLACE INTO cached_inbox VALUES (1, ?)",
					JSON.stringify(after.inbox)
				)
			: db.runAsync("DELETE FROM cached_inbox"));
	}
	const gone = Object.keys(before.chats).filter((id) => !after.chats[id]);
	const changed = Object.entries(after.chats).filter(
		([id, chat]) => chat !== before.chats[id]
	);
	await Promise.all([
		...gone.map((id) =>
			db.runAsync("DELETE FROM cached_chats WHERE conversation_id = ?", id)
		),
		...changed.map(([id, chat]) =>
			db.runAsync(
				"INSERT OR REPLACE INTO cached_chats VALUES (?, ?)",
				id,
				JSON.stringify(chat)
			)
		),
	]);
}
