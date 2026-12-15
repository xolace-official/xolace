import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every memory model or embedding call is counted in the cost ledger (#1076):
 * the function that makes it records it through `recordMemoryCost` (or
 * `recordEmbedding` / `recordAnthropicCall`) itself, unless it hands the
 * tokens back to a caller that does. And every reader that blocks by the
 * do-not-record list reads it whole, through `doNotRecordOf`. This scans
 * convex/memory/ for both. Lexical: a function is a top-level declaration,
 * and a call made through a helper outside the lists below is not seen.
 */
const SPENDS =
	/(?<!function )\b(?:request[A-Z]\w*|embedQuery|embed|embedMany|generateText|generateObject|getAnthropicClient|search(?:Episodes|Items|Tools))\(|\brag\.(?:add|addAsync|search)\(|\.messages\.(?:create|stream)\(/;
const RECORDS = /\brecord(?:MemoryCost|Embedding|AnthropicCall)\(/;

/** Functions that return the tokens they spent for their caller to record. */
const HANDS_BACK: Record<string, string> = {
	searchEpisodes: "returns embedTokens; recall (memory/gate.ts) records them",
	searchItems: "returns embedTokens; recall (memory/gate.ts) records them",
	searchTools: "returns embedTokens; recall and fittingTools record them",
};

/**
 * Reads of the do-not-record table other than `doNotRecordOf`, per file, and
 * why none of them blocks by the list. A new read changes the count: route it
 * through `doNotRecordOf`, or add it here if it doesn't block.
 */
const LIST_READS: Record<string, [number, string]> = {
	"memory/doNotRecord.ts": [1, "doNotRecordOf itself"],
	"memory/forget.ts": [2, "one forget's own entries, to rebuild or undo it"],
	"memory/gate.ts": [1, "fallbackCut: whether the list has any entry"],
	"memory/remember.ts": [1, "the newest entries, shown to their owner"],
};
const LIST_READ = /\.query\(\s*["']memory_do_not_record["']\s*\)/g;

const ROOT = path.resolve(process.cwd(), "convex");

function sources(dir = path.join(ROOT, "memory")): string[] {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return sources(full);
		}
		return entry.name.endsWith(".ts") &&
			!entry.name.endsWith(".test.ts") &&
			!entry.name.endsWith(".eval.ts")
			? [path.relative(ROOT, full)]
			: [];
	});
}

/** The source cut at each top-level declaration, with its first line. */
function declarations(src: string) {
	const lines = src.split("\n");
	const starts = lines.flatMap((line, i) =>
		/^(export |async |function |const |let )/.test(line) ? [i] : []
	);
	return starts.map((start, n) => ({
		body: lines.slice(start, starts[n + 1] ?? lines.length).join("\n"),
		line: start + 1,
		name: lines[start]?.match(/(?:function|const|let)\s+(\w+)/)?.[1] ?? "",
	}));
}

/** Declarations that spend on a model or embedder and neither record nor hand back. */
function unrecorded(file: string, src: string): string[] {
	return declarations(src)
		.filter(
			({ body, name }) =>
				SPENDS.test(body) && !RECORDS.test(body) && !(name in HANDS_BACK)
		)
		.map(({ line, name }) => `${file}:${line} ${name}`);
}

describe("memory cost and do-not-record boundary", () => {
	const files = sources();
	const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

	it("finds memory's sources (guards against a broken walk)", () => {
		expect(files.length).toBeGreaterThan(20);
		expect(files).toContain("memory/costLedger.ts");
		expect(files).toContain("memory/episodes.ts");
	});

	it("records every model and embedding call in the cost ledger", () => {
		expect(files.flatMap((file) => unrecorded(file, read(file)))).toEqual([]);
	});

	it("reads the do-not-record list whole, through doNotRecordOf", () => {
		const counts = Object.fromEntries(
			files
				.map((file) => [file, [...read(file).matchAll(LIST_READ)].length])
				.filter(([, count]) => count !== 0)
		);
		expect(counts).toEqual(
			Object.fromEntries(
				Object.entries(LIST_READS).map(([file, [count]]) => [file, count])
			)
		);
	});

	it("sees a call that isn't recorded", () => {
		const call =
			"export async function f(ctx) {\n\tconst r = await requestX(p);\n";
		expect(unrecorded("x.ts", call)).toEqual(["x.ts:1 f"]);
		expect(
			unrecorded("x.ts", `${call}\tawait recordAnthropicCall(ctx, r);\n}`)
		).toEqual([]);
		expect(
			unrecorded(
				"x.ts",
				"const g = async () => {\n\tawait rag.add(ctx, e);\n};"
			)
		).toEqual(["x.ts:1 g"]);
		expect(
			unrecorded(
				"x.ts",
				"export async function searchItems(ctx) {\n\trag.search(ctx, q);\n}"
			)
		).toEqual([]);
	});
});
