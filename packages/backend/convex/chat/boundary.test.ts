import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** ADR 0018's wall around the conversation core. */

const ROOT = path.resolve(process.cwd(), "convex");
const CORE = "chat/core/";

/** `chat_*` tables from before the core, and who may touch them until they go. */
const STREAM_ERA: Record<string, string[]> = {
	chat_moderation_events: ["ai/chat/moderate.ts", "lib/conversationErasure.ts"],
};

const DB_CALL =
	/\.(?:query|get|insert|patch|replace|delete|normalizeId)\(\s*["'`](\w+)["'`]/g;
/** `db.get(id)`: no table named, so nothing here could tell which it reads. */
const DB_CALL_BY_ID = /\bdb\s*\.(?:get|patch|replace|delete)\(\s*(?!["'`\s])/g;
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
		const unnamed = files
			.filter(
				(file) => file.startsWith("chat/") || file.startsWith("xolacers/")
			)
			.flatMap((file) =>
				matches(file, DB_CALL_BY_ID).map((call) => `${file}: ${call}`)
			);
		expect(unnamed).toEqual([]);
	});

	it("the core imports only lib/, _generated and Convex itself", () => {
		const allowed = [CORE, "lib/", "_generated/", "convex/"];
		expect(
			importsMatching(core, (target) =>
				allowed.some((prefix) => target.startsWith(prefix))
			)
		).toEqual([]);
	});

	it("no AI, memory or understanding code imports chat/", () => {
		const readers = files.filter((file) => READS_NO_CHAT.test(file));
		expect(readers).toContain("understanding.ts");
		expect(
			importsMatching(readers, (target) => !target.startsWith("chat/"))
		).toEqual([]);
	});

	it("every Stream-era exception is still needed", () => {
		const stale = Object.entries(STREAM_ERA).flatMap(([table, allowed]) =>
			allowed.filter((file) => !tablesIn(file).includes(table))
		);
		expect(stale).toEqual([]);
	});
});
