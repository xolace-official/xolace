/**
 * Fails on Biome suppressions that hide more than one diagnostic: a reasoned
 * `biome-ignore` covers one rule on one line, and that is the only kind allowed
 * for lint rules and Grit plugins.
 *
 * Rejected:
 *   - `biome-ignore lint: …` and `biome-ignore lint/plugin: …`, which silence
 *     every rule or every plugin on the line;
 *   - `biome-ignore-all` and `biome-ignore-start` for `lint`, `lint/plugin` or
 *     one plugin, which silence a whole file or range. A plugin such as
 *     `no-unreasoned-effect` wants a reason on each call it reports.
 *
 * Usage: bun scripts/check-suppressions.ts [files...]
 *   With no files, checks every tracked file Biome lints.
 */
import { readFileSync } from "node:fs";
import { extname, join } from "node:path";

import { findRepoRoot, git } from "./lib/workspace";

export interface LooseSuppression {
	line: number;
	reason: string;
}

const SUPPRESSION =
	/(?:\/\/|\/\*)\s*biome-ignore(?<scope>-all|-start|-end)?\s+(?<rules>[^:\n]+):/;
const PLUGIN_PREFIX = "lint/plugin/";
const WHITESPACE = /\s+/;

const LINTED_EXTENSIONS = new Set([
	".cjs",
	".cts",
	".js",
	".jsx",
	".mjs",
	".mts",
	".ts",
	".tsx",
]);

const BLANKET = new Set(["lint", "lint/plugin"]);

const describeRule = (rule: string, scope: string | undefined) => {
	if (BLANKET.has(rule)) {
		return `\`${rule}\` silences every ${rule === "lint" ? "rule" : "plugin"}; name the one rule`;
	}
	if (
		rule.startsWith(PLUGIN_PREFIX) &&
		(scope === "-all" || scope === "-start")
	) {
		return `\`biome-ignore${scope}\` for ${rule} silences it for a range; give each reported line its own reasoned \`biome-ignore\``;
	}
	return null;
};

/** Every suppression in `text` that hides more than one diagnostic. */
export const findLooseSuppressions = (text: string): LooseSuppression[] => {
	const found: LooseSuppression[] = [];
	const lines = text.split("\n");
	for (const [index, content] of lines.entries()) {
		const match = SUPPRESSION.exec(content);
		const scope = match?.groups?.scope;
		const rules = match?.groups?.rules;
		// The end of a range repeats its start, which is reported already.
		if (!rules || scope === "-end") {
			continue;
		}
		for (const rule of rules.trim().split(WHITESPACE)) {
			const reason = describeRule(rule, scope);
			if (reason) {
				found.push({ line: index + 1, reason });
			}
		}
	}
	return found;
};

const trackedLintedFiles = (root: string): string[] =>
	git(["ls-files"], root)
		.split("\n")
		.filter((file) => LINTED_EXTENSIONS.has(extname(file)));

/** `file:line  reason` for each loose suppression in `files`, relative to `root`. */
export const reportLooseSuppressions = (
	root: string,
	files: string[]
): string[] => {
	const report: string[] = [];
	for (const file of files) {
		if (!LINTED_EXTENSIONS.has(extname(file))) {
			continue;
		}
		let text: string;
		try {
			text = readFileSync(join(root, file), "utf8");
		} catch {
			// Deleted in the working tree: nothing to check.
			continue;
		}
		for (const { line, reason } of findLooseSuppressions(text)) {
			report.push(`${file}:${line}  ${reason}`);
		}
	}
	return report;
};

if (import.meta.main) {
	const root = findRepoRoot(process.cwd());
	const args = process.argv.slice(2);
	const files = args.length > 0 ? args : trackedLintedFiles(root);
	const report = reportLooseSuppressions(root, files);
	for (const entry of report) {
		process.stdout.write(`${entry}\n`);
	}
	if (report.length > 0) {
		process.stdout.write(
			`\n${report.length} loose Biome suppression(s). Name one rule per line, with its reason.\n`
		);
		process.exitCode = 1;
	}
}
