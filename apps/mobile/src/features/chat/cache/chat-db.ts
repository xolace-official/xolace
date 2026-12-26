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
	type SQLiteBindValue,
	type SQLiteDatabase,
} from "expo-sqlite";
import { Platform } from "react-native";

const NAME = "chat.db";
/** In SecureStore: the database's key, and the Clerk user whose chats it opens. */
const LOCK = "xolace.chat-db";
const KEY_BYTES = 32;
/** A file that isn't a database, for this key, or a broken one. SQLite's own words, on both. */
const DAMAGED = /file is not a database|database disk image is malformed/;

interface Lock {
	key: string;
	owner: string;
}

export type ChatDb = SQLiteDatabase;

/**
 * This person's chat database, once `read` has read it: a new, empty one when there is none, its
 * key is gone, it is damaged, or it is someone else's. It holds messages that are nowhere else, so
 * any other failure leaves it as it is, for the next start. Its errors can carry SQL and paths:
 * never log one.
 */
export async function openChatDb(
	owner: string,
	read: (db: ChatDb) => Promise<void>
): Promise<ChatDb> {
	const lock = await readLock();
	if (lock?.owner === owner) {
		try {
			return await unlock(lock.key, read);
		} catch (error) {
			if (!DAMAGED.test(String(error))) {
				throw error;
			}
		}
	}
	await deleteChatDb();
	const key = Array.from(getRandomBytes(KEY_BYTES), (byte) =>
		byte.toString(16).padStart(2, "0")
	).join("");
	await setItemAsync(LOCK, JSON.stringify({ key, owner } satisfies Lock), {
		keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
	});
	return unlock(key, read);
}

/** Whose chats this phone has, if anyone's. It rejects while the key store gives nothing out. */
export const lastChatOwner = async (): Promise<string | undefined> =>
	(await readLock())?.owner;

/** From here on nobody can open the database again, even when the app closes before it is deleted. */
export const forgetChatKey = () => deleteItemAsync(LOCK);

/** Deletes the key, if it is still there, then the database. Close the database first. */
export async function deleteChatDb(): Promise<void> {
	const [key] = await Promise.allSettled([forgetChatKey()]);
	await deleteDatabaseAsync(NAME).catch(() => undefined);
	const file = new File(`file://${defaultDatabaseDirectory}`, NAME);
	if (key.status === "rejected" || file.exists) {
		throw new Error("The chat database or its key could not be deleted");
	}
}

/** SQL, and its values. */
export type Statement = [sql: string, ...values: SQLiteBindValue[]];

/** Writes all of it or nothing. One at a time: after one fails, none may still be on its way. */
export const writeTogether = (db: ChatDb, statements: Statement[]) =>
	db.withTransactionAsync(async () => {
		for (const statement of statements) {
			// biome-ignore lint/performance/noAwaitInLoops: see above.
			await db.runAsync(...statement);
		}
	});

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

async function unlock(
	key: string,
	read: (db: ChatDb) => Promise<void>
): Promise<ChatDb> {
	// Its own connection: a shared one is also handed to Expo's dev tools.
	const db = await openDatabaseAsync(NAME, { useNewConnection: true });
	try {
		await db.execAsync(`PRAGMA key = "x'${key}'"`);
		// A build without SQLCipher ignores the key, and would write the chats in the clear.
		if (!(await db.getFirstAsync("PRAGMA cipher_version"))) {
			throw new Error("This build has no SQLCipher");
		}
		await read(db);
		return db;
	} catch (error) {
		await db.closeAsync();
		throw error;
	}
}
