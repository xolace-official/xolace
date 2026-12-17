/**
 * Git merge driver for `packages/backend/convex/_generated/api.d.ts`.
 *
 * Two branches that each add a backend module both insert lines into the
 * file's two sorted module lists (the `import type * as` lines and the
 * `fullApi` entries), and git reports a conflict whenever the insertions are
 * close. Both lists are keyed by module path, so they merge as sets: keep
 * every module either side added, drop one either side removed. Everything
 * else in the file goes through `git merge-file`; if that conflicts too, the
 * driver leaves git's ordinary conflict markers. `convex codegen` stays the
 * source of truth, and the codegen drift check in check:changed and CI still
 * runs on the result.
 *
 * Registered by `bun install` (the root `prepare` script runs
 * `--install`) and wired in `.gitattributes`.
 *
 * Usage: bun scripts/merge-convex-api.ts %O %A %B   (git fills these in)
 *        bun scripts/merge-convex-api.ts --install
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DRIVER = "convex-api";
const IMPORT_LINE = /^import type \* as \w+ from "\.\.\/(?<path>[^"]+)\.js";$/;
const ENTRY_LINE = /^ {2}"?(?<path>[^":\s]+)"?: typeof \w+;$/;
const FULL_API_START = "declare const fullApi: ApiFromModules<{";
const FULL_API_END = "}>;";
const IMPORTS_SLOT = "/* @@convex-api-merge imports@@ */";
const ENTRIES_SLOT = "/* @@convex-api-merge entries@@ */";

interface Split {
	readonly entries: Map<string, string>;
	readonly imports: Map<string, string>;
	/** The file with each module list replaced by one placeholder line. */
	readonly rest: string;
}

/** Pulls both module lists out of api.d.ts; undefined if the file isn't shaped as expected. */
export const splitApi = (text: string): Split | undefined => {
	const lines = text.split("\n");
	const start = lines.indexOf(FULL_API_START);
	const end = lines.indexOf(FULL_API_END, start);
	if (start < 0 || end < 0) {
		return;
	}
	const imports = new Map<string, string>();
	const entries = new Map<string, string>();
	const rest: string[] = [];
	lines.forEach((line, index) => {
		const inFullApi = index > start && index < end;
		const match = (inFullApi ? ENTRY_LINE : IMPORT_LINE).exec(line);
		const path = match?.groups?.path;
		if (path === undefined) {
			rest.push(line);
			return;
		}
		const list = inFullApi ? entries : imports;
		if (list.size === 0) {
			rest.push(inFullApi ? ENTRIES_SLOT : IMPORTS_SLOT);
		}
		list.set(path, line);
	});
	return { entries, imports, rest: rest.join("\n") };
};

/**
 * Three-way merge of one module list. Undefined when both sides changed the
 * same module's line differently.
 */
export const mergeModules = (
	base: Map<string, string>,
	ours: Map<string, string>,
	theirs: Map<string, string>
): Map<string, string> | undefined => {
	const merged = new Map<string, string>();
	const paths = new Set([...base.keys(), ...ours.keys(), ...theirs.keys()]);
	for (const path of paths) {
		const [b, o, t] = [base.get(path), ours.get(path), theirs.get(path)];
		let line: string | undefined;
		if (o === t || t === b) {
			line = o;
		} else if (o === b) {
			line = t;
		} else {
			return;
		}
		if (line !== undefined) {
			merged.set(path, line);
		}
	}
	return merged;
};

// codegen sorts both lists by module path, by code point.
const sortedLines = (list: Map<string, string>): string =>
	[...list.keys()]
		.sort((a, b) => (a < b ? -1 : Number(a > b)))
		.map((path) => list.get(path))
		.join("\n");

/** `git merge-file -p` on three texts; undefined when it conflicts. */
const mergeText = (
	base: string,
	ours: string,
	theirs: string
): string | undefined => {
	const dir = mkdtempSync(join(tmpdir(), "convex-api-merge-"));
	try {
		const files = [ours, base, theirs].map((text, index) => {
			const file = join(dir, String(index));
			writeFileSync(file, text);
			return file;
		});
		const result = spawnSync("git", ["merge-file", "-p", ...files], {
			encoding: "utf8",
		});
		return result.status === 0 ? result.stdout : undefined;
	} finally {
		rmSync(dir, { force: true, recursive: true });
	}
};

/** The merged api.d.ts, or undefined to fall back to git's own conflict. */
export const mergeConvexApi = (
	base: string,
	ours: string,
	theirs: string
): string | undefined => {
	const [b, o, t] = [splitApi(base), splitApi(ours), splitApi(theirs)];
	if (!(b && o && t)) {
		return;
	}
	const imports = mergeModules(b.imports, o.imports, t.imports);
	const entries = mergeModules(b.entries, o.entries, t.entries);
	const rest = mergeText(b.rest, o.rest, t.rest);
	if (!(imports && entries && rest !== undefined)) {
		return;
	}
	return rest
		.replace(IMPORTS_SLOT, () => sortedLines(imports))
		.replace(ENTRIES_SLOT, () => sortedLines(entries));
};

const install = () => {
	const config = (key: string, value: string) =>
		spawnSync("git", ["config", "--local", key, value], { stdio: "inherit" });
	config(
		`merge.${DRIVER}.name`,
		"convex/_generated/api.d.ts: merge the module lists as sets"
	);
	// Git runs merge drivers from the worktree's top directory.
	config(`merge.${DRIVER}.driver`, "bun scripts/merge-convex-api.ts %O %A %B");
};

const runDriver = ([basePath, oursPath, theirsPath]: string[]) => {
	if (!(basePath && oursPath && theirsPath)) {
		process.stderr.write("usage: merge-convex-api.ts <base> <ours> <theirs>\n");
		return 2;
	}
	const read = (file: string) => readFileSync(file, "utf8");
	const merged = mergeConvexApi(
		read(basePath),
		read(oursPath),
		read(theirsPath)
	);
	if (merged !== undefined) {
		writeFileSync(oursPath, merged);
		return 0;
	}
	// Leave git's usual conflict markers in the file for a person to resolve.
	const result = spawnSync("git", [
		"merge-file",
		"-L",
		"ours",
		"-L",
		"base",
		"-L",
		"theirs",
		oursPath,
		basePath,
		theirsPath,
	]);
	return result.status === 0 ? 0 : 1;
};

if (import.meta.main) {
	const args = process.argv.slice(2);
	if (args[0] === "--install") {
		// Outside a git checkout (a tarball install) there is nothing to register.
		if (
			spawnSync("git", ["rev-parse", "--git-dir"], { stdio: "ignore" })
				.status === 0
		) {
			install();
		}
	} else {
		process.exitCode = runDriver(args);
	}
}
