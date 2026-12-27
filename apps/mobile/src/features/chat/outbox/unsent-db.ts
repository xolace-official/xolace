import { type ChatDb, type Statement, writeTogether } from "../cache/chat-db";
import { type Draft, unanswered } from "./drafts";
import type { UnsentMessage } from "./queue";
import type { OnlyHere, ReadPoint } from "./unsent";

/**
 * The tables of what only this phone has. They outlive app updates, so each row says which shape
 * it has. To change a shape, raise the version and have `shapeOf` turn the older ones into it:
 * never drop a table, nor a row this build can't read.
 */
const ROW_VERSION = 1;

interface Row {
	id: string;
	value: string;
	version: number;
}

export async function readUnsent(db: ChatDb, owner: string): Promise<OnlyHere> {
	const reads = await readTable(db, owner, "read_points", isReadPoint);
	const intro = await readTable(db, owner, "intro", isSeen);
	return {
		drafts: new Map(
			[...(await readTable(db, owner, "drafts", isDraft))].map(
				([id, draft]) => [id, unanswered(draft)]
			)
		),
		introSeen: intro.has(SEEN),
		outbox: await readTable(db, owner, "outbox", isMessage),
		// The app closed before the server had them.
		reads: new Map(
			[...reads].map(([id, point]) => [id, { ...point, queued: true }])
		),
		taken: new Map(),
	};
}

async function readTable<T>(
	db: ChatDb,
	owner: string,
	table: string,
	isValue: (value: unknown) => value is T
): Promise<ReadonlyMap<string, T>> {
	await db.execAsync(
		`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, clerk_user_id TEXT NOT NULL, version INTEGER NOT NULL, value TEXT NOT NULL)`
	);
	await db.runAsync(`DELETE FROM ${table} WHERE clerk_user_id <> ?`, owner);
	const rows = await db.getAllAsync<Row>(
		`SELECT id, version, value FROM ${table}`
	);
	return new Map(
		rows.flatMap((row) => {
			const value = shapeOf(row);
			return isValue(value) ? [[row.id, value]] : [];
		})
	);
}

/** Null for a row that is broken, or from a later build. */
function shapeOf({ value, version }: Row): unknown {
	try {
		return version === ROW_VERSION ? JSON.parse(value) : null;
	} catch {
		return null;
	}
}

/** The one row there can be in `intro`. */
const SEEN = "seen";
const isSeen = (value: unknown): value is true => value === true;
const introRows = ({ introSeen }: OnlyHere): ReadonlyMap<string, true> =>
	new Map(introSeen ? [[SEEN, true]] : []);

const isMessage = (value: unknown): value is UnsentMessage =>
	typeof value === "object" &&
	value !== null &&
	"clientId" in value &&
	"conversationId" in value &&
	"text" in value &&
	typeof value.text === "string" &&
	"writtenAt" in value &&
	typeof value.writtenAt === "number";

const isDraft = (value: unknown): value is Draft =>
	typeof value === "object" &&
	value !== null &&
	"own" in value &&
	typeof value.own === "string" &&
	"edits" in value &&
	typeof value.edits === "object" &&
	value.edits !== null;

const isReadPoint = (value: unknown): value is ReadPoint =>
	typeof value === "object" &&
	value !== null &&
	"conversationId" in value &&
	"itemId" in value &&
	"ordinal" in value &&
	typeof value.ordinal === "number";

/**
 * A message leaves the draft as it joins the outbox, so the tables are written together: what is
 * written here is nowhere else.
 */
export const writeUnsent = (
	db: ChatDb,
	before: OnlyHere,
	after: OnlyHere,
	owner: string
): Promise<void> =>
	writeTogether(db, [
		...changesTo("drafts", owner, before.drafts, after.drafts),
		...changesTo("outbox", owner, before.outbox, after.outbox),
		...changesTo("read_points", owner, before.reads, after.reads),
		...changesTo("intro", owner, introRows(before), introRows(after)),
	]);

function changesTo(
	table: string,
	owner: string,
	before: ReadonlyMap<string, unknown>,
	after: ReadonlyMap<string, unknown>
): Statement[] {
	const gone = [...before.keys()].filter((id) => !after.has(id));
	const changed = [...after].filter(([id, value]) => value !== before.get(id));
	return [
		...gone.map((id): Statement => [`DELETE FROM ${table} WHERE id = ?`, id]),
		...changed.map(
			([id, value]): Statement => [
				`INSERT OR REPLACE INTO ${table} VALUES (?, ?, ?, ?)`,
				id,
				owner,
				ROW_VERSION,
				JSON.stringify(value),
			]
		),
	];
}
