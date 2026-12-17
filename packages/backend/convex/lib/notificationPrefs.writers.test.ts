import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `notifications.dailyQuote` and the time zone change only through
 * `updateNotificationPrefs`, which moves the `daily_quote_pushes` row (and the
 * event nudges) with them. This scans the backend's source for any other write
 * of `preferences.notifications`. Lexical: a write by id alone
 * (`ctx.db.patch(id, …)`, no table name) is not seen.
 */
const WRITER = "lib/notificationPrefs.ts";

/** Fresh rows written whole, with notifications at their defaults. */
const INSERTS: Record<string, string> = {
	"memoryEval/seed.ts": "a memory eval persona's preferences",
	"users.ts": "a new account's preferences",
};

const ROOT = path.resolve(process.cwd(), "convex");
const PREFERENCES_WRITE =
	/\bdb\.(patch|replace|insert)\(\s*["']preferences["']/g;
const SETS_QUOTE = /\b(dailyQuote|timezone)\b/;
const SETS_NOTIFICATIONS = /\bnotifications\b/;
const ASSIGNS =
	/\.notifications\s*=[^=]|\[\s*["']notifications["']\s*\]\s*=[^=]/;

function sources(dir = ROOT): string[] {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "_generated" ? [] : sources(full);
		}
		return entry.name.endsWith(".ts") &&
			!entry.name.endsWith(".test.ts") &&
			!entry.name.endsWith(".eval.ts")
			? [path.relative(ROOT, full)]
			: [];
	});
}

/** Each `preferences` write in the source: its kind, line and argument text. */
function preferencesWrites(src: string) {
	return [...src.matchAll(PREFERENCES_WRITE)].map((match) => {
		const open = match.index + match[0].indexOf("(");
		let depth = 0;
		let close = open;
		for (; close < src.length; close++) {
			if (src[close] === "(") {
				depth += 1;
			} else if (src[close] === ")") {
				depth -= 1;
				if (depth === 0) {
					break;
				}
			}
		}
		return {
			args: src.slice(open, close),
			kind: match[1],
			line: src.slice(0, match.index).split("\n").length,
		};
	});
}

/** Where a source writes notification preferences outside the one writer. */
function strayWrites(file: string, src: string): string[] {
	if (file === WRITER) {
		return [];
	}
	const writes = preferencesWrites(src).flatMap(({ args, kind, line }) => {
		if (SETS_QUOTE.test(args)) {
			return [`${file}:${line} sets the daily quote or time zone`];
		}
		if (
			SETS_NOTIFICATIONS.test(args) &&
			!(kind === "insert" && file in INSERTS)
		) {
			return [`${file}:${line} writes notifications`];
		}
		return [];
	});
	return ASSIGNS.test(src)
		? [...writes, `${file}: assigns .notifications`]
		: writes;
}

describe("notification preferences' one writer", () => {
	const files = sources();

	it("finds the backend's sources (guards against a broken walk)", () => {
		expect(files.length).toBeGreaterThan(100);
		expect(files).toContain(WRITER);
		for (const file of Object.keys(INSERTS)) {
			expect(files).toContain(file);
		}
	});

	it("writes preferences.notifications only through updateNotificationPrefs", () => {
		const stray = files.flatMap((file) =>
			strayWrites(file, fs.readFileSync(path.join(ROOT, file), "utf8"))
		);
		expect(stray).toEqual([]);
	});

	it("sees a stray write", () => {
		expect(
			strayWrites(
				"x.ts",
				'await ctx.db.patch("preferences", id, { notifications: { ...n, timezone } });'
			)
		).toEqual(["x.ts:1 sets the daily quote or time zone"]);
		expect(
			strayWrites(
				"x.ts",
				'await ctx.db.patch("preferences", id, { notifications });'
			)
		).toEqual(["x.ts:1 writes notifications"]);
		expect(
			strayWrites(
				"users.ts",
				'ctx.db.insert("preferences", { notifications: d });'
			)
		).toEqual([]);
		expect(strayWrites("x.ts", "patch.notifications = next;")).toEqual([
			"x.ts: assigns .notifications",
		]);
		expect(
			strayWrites("x.ts", 'ctx.db.patch("preferences", id, { quotes: q });')
		).toEqual([]);
	});
});
