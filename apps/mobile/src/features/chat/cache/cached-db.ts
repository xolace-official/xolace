import type { CachedChats } from "./cached";
import { type ChatDb, type Statement, writeTogether } from "./chat-db";

/**
 * The copy's own tables in the chat database. Raise the version when what is kept changes shape: a
 * copy of another version is emptied, and filled again from the server. So is one that can't be
 * read. Nothing else in the database goes by it.
 */
const CACHE_VERSION = 1;

export async function readCache(db: ChatDb): Promise<CachedChats> {
	const version = await db.getFirstAsync<{ user_version: number }>(
		"PRAGMA user_version"
	);
	if (version?.user_version !== CACHE_VERSION) {
		await emptyTables(db);
	}
	const inbox = await db.getFirstAsync<{ rows: string }>(
		"SELECT rows FROM cached_inbox"
	);
	const chats = await db.getAllAsync<{ chat: string; conversation_id: string }>(
		"SELECT conversation_id, chat FROM cached_chats"
	);
	try {
		return {
			chats: new Map(
				chats.map(({ chat, conversation_id }) => [
					conversation_id,
					JSON.parse(chat),
				])
			),
			inbox: inbox ? JSON.parse(inbox.rows) : undefined,
		};
	} catch {
		await emptyTables(db);
		return { chats: new Map(), inbox: undefined };
	}
}

const emptyTables = (db: ChatDb) =>
	db.execAsync(`
		BEGIN;
		DROP TABLE IF EXISTS cached_inbox;
		DROP TABLE IF EXISTS cached_chats;
		CREATE TABLE cached_inbox (one INTEGER PRIMARY KEY CHECK (one = 1), rows TEXT NOT NULL);
		CREATE TABLE cached_chats (conversation_id TEXT PRIMARY KEY, chat TEXT NOT NULL);
		PRAGMA user_version = ${CACHE_VERSION};
		COMMIT;
	`);

/** Writes what changed since the database last had it all. */
export function writeCache(
	db: ChatDb,
	before: CachedChats,
	after: CachedChats
): Promise<void> {
	const statements: Statement[] = [];
	if (after.inbox !== before.inbox) {
		statements.push(
			after.inbox
				? [
						"INSERT OR REPLACE INTO cached_inbox VALUES (1, ?)",
						JSON.stringify(after.inbox),
					]
				: ["DELETE FROM cached_inbox"]
		);
	}
	for (const id of before.chats.keys()) {
		if (!after.chats.has(id)) {
			statements.push([
				"DELETE FROM cached_chats WHERE conversation_id = ?",
				id,
			]);
		}
	}
	for (const [id, chat] of after.chats) {
		if (chat !== before.chats.get(id)) {
			statements.push([
				"INSERT OR REPLACE INTO cached_chats VALUES (?, ?)",
				id,
				JSON.stringify(chat),
			]);
		}
	}
	return writeTogether(db, statements);
}
