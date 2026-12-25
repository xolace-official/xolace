import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ADR 0018's wall around the conversation core, checked in each file's text. It does
 * not catch, so review must:
 * - chat read through another module: a file that imports or runs something outside
 *   `chat/` which itself calls the core or `api.chat` (`xolacers/` does);
 * - a database under another name (`const reader = ctx.db; reader.get(id)`) when the
 *   call names no table, or a helper that is handed `ctx.db`;
 * - `api` or `internal` taken apart first (`const { chat } = internal`), or a function
 *   named by a string (`makeFunctionReference("chat/reads:items")`).
 */

const ROOT = path.resolve(process.cwd(), "convex");
const CORE = "chat/core/";

/** `chat_*` tables from before the core, and who may touch them until they go. */
const STREAM_ERA: Record<string, string[]> = {
	chat_moderation_events: ["ai/chat/moderate.ts", "lib/conversationErasure.ts"],
};

const DB_CALL =
	/\.(?:query|get|insert|patch|replace|delete|normalizeId)\(\s*["'`](\w+)["'`]/g;
/**
 * What a `db` call is given in place of a table's name in quotes: an id, a constant,
 * a variable. Nothing here could tell which table that is.
 */
const DB_CALL_UNNAMED =
	/\bdb\s*\.\s*(?:query|get|insert|patch|replace|delete|normalizeId)\(\s*(?!["'\s])([^\s,)]+)/g;
/** Calls like that from before this rule, in files that name no `chat_*` table. */
const UNNAMED_BEFORE: Record<string, string[]> = {
	"memory/items.ts": ["table"],
	"monthlyEvents/events.ts": ["existing._id"],
};
const CHAT_FUNCTION = /\b(?:api|internal)\s*(?:\.\s*chat\b|\[)/g;
const IMPORT = /(?:\bfrom|\bimport\(|\bimport)\s*["']([^"']+)["']/g;

function sources(dir = ROOT): string[] {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "_generated" || entry.name === "test"
				? []
				: sources(full);
		}
		return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
			? [path.relative(ROOT, full)]
			: [];
	});
}

const files = sources();
const core = files.filter((file) => file.startsWith(CORE));
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const matches = (file: string, pattern: RegExp) =>
	[...read(file).matchAll(pattern)].map((match) => match[1] ?? match[0]);

const tablesIn = (file: string) => matches(file, DB_CALL);
const isChatTable = (table: string) => table.startsWith("chat_");

/** What a file imports, as paths from `convex/`; a package keeps its name. */
const importsOf = (file: string) =>
	matches(file, IMPORT).map((specifier) =>
		specifier.startsWith(".")
			? path.normalize(path.join(path.dirname(file), specifier))
			: specifier
	);

const importsMatching = (
	from: string[],
	allowed: (target: string) => boolean
) =>
	from.flatMap((file) =>
		importsOf(file)
			.filter((target) => !allowed(target))
			.map((target) => `${file} -> ${target}`)
	);

const READS_NO_CHAT = /^(ai|memory|understanding)(\/|\.ts$)/;

describe("the conversation core's boundary", () => {
	it("finds the sources (guards against a broken walk)", () => {
		expect(files.length).toBeGreaterThan(100);
		expect(core).toContain("chat/core/timeline.ts");
		expect(core.flatMap(tablesIn)).toContain("chat_items");
	});

	it("only the core touches chat_* tables", () => {
		const leaks = files
			.filter((file) => !file.startsWith(CORE))
			.flatMap((file) =>
				tablesIn(file)
					.filter(isChatTable)
					.filter((table) => !STREAM_ERA[table]?.includes(file))
					.map((table) => `${file}: ${table}`)
			);
		expect(leaks).toEqual([]);
	});

	it("the core touches no other table", () => {
		const others = core.flatMap((file) =>
			tablesIn(file)
				.filter((table) => !isChatTable(table))
				.map((table) => `${file}: ${table}`)
		);
		expect(others).toEqual([]);
	});

	it("every table is named where it is read, so the two checks above see it", () => {
		const unnamed = files.flatMap((file) =>
			matches(file, DB_CALL_UNNAMED)
				.filter((given) => !UNNAMED_BEFORE[file]?.includes(given))
				.map((given) => `${file}: ${given}`)
		);
		expect(unnamed).toEqual([]);
	});

	it("the files let off that rule name no chat_* table, and still need it", () => {
		for (const [file, allowed] of Object.entries(UNNAMED_BEFORE)) {
			expect(read(file)).not.toContain("chat_");
			expect(new Set(matches(file, DB_CALL_UNNAMED))).toEqual(new Set(allowed));
		}
	});

	it("the core imports only lib/, _generated and Convex itself", () => {
		const allowed = [CORE, "lib/", "_generated/", "convex/"];
		expect(
			importsMatching(core, (target) =>
				allowed.some((prefix) => target.startsWith(prefix))
			)
		).toEqual([]);
	});

	it("no AI, memory or understanding code imports chat/ or runs its functions", () => {
		const readers = files.filter((file) => READS_NO_CHAT.test(file));
		expect(readers).toContain("understanding.ts");
		expect(
			importsMatching(readers, (target) => !target.startsWith("chat/"))
		).toEqual([]);
		expect(
			readers.flatMap((file) =>
				matches(file, CHAT_FUNCTION).map((call) => `${file}: ${call}`)
			)
		).toEqual([]);
	});

	it("every Stream-era exception is still needed", () => {
		const stale = Object.entries(STREAM_ERA).flatMap(([table, allowed]) =>
			allowed.filter((file) => !tablesIn(file).includes(table))
		);
		expect(stale).toEqual([]);
	});
});
