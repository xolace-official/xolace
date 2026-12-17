/**
 * React Compiler coverage (admin, and packages/ui, which admin and web both compile). The compiler skips a function it can't
 * handle without a word, and that function then re-renders unmemoized; the
 * `no-manual-memo` rule assumes it doesn't. This compiles every source file
 * with the plugin and options `next build` uses (\`reactCompiler: true\`) and
 * fails on any bailout that isn't listed below.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const SOURCE_DIRS = ["apps/admin/src", "packages/ui/src"];

// A file that bails today, and why. Fix the cause and delete the line; the
// test fails on a line whose file now compiles. Never add a line: change the
// code so the compiler can handle it (CODING_STANDARDS.md, "React").
const KNOWN_BAILOUTS: Record<string, string> = {
	"apps/admin/src/components/providers.tsx": "passes a hook as a value",
	"apps/admin/src/features/content/new-named-dialog.tsx": "try without catch",
	"apps/admin/src/features/events/event-editor.tsx": "try without catch",
	"apps/admin/src/features/imports/imports-provider.tsx":
		"throw inside try/catch",
	"apps/admin/src/features/library/hubs/hub-editor-provider.tsx":
		"try without catch",
	"apps/admin/src/features/make/use-make-settings.ts":
		"reads a ref during render",
	"apps/admin/src/features/media/pick-file-button.tsx": "try without catch",
	"apps/admin/src/features/memory/backfill/plan-form.tsx":
		"conditional or optional chain inside try/catch",
	"packages/ui/src/components/file-upload.tsx":
		"reads a ref during render; reassigns a value after render",
	"packages/ui/src/components/sortable.tsx":
		"reads a ref during render; a manual memo it cannot keep",
	"packages/ui/src/components/stepper.tsx":
		"reads a ref during render; a manual memo it cannot keep",
};

const SOURCE_FILE = /\.tsx?$/;
const NOT_SOURCE = /\.(test\.tsx?|d\.ts)$/;

// Next's own Babel, and the plugin options it builds for a production client.
const requireFromApp = createRequire(
	path.join(import.meta.dirname, "../package.json")
);
const babel: {
	transformFileSync: (
		file: string,
		options: Record<string, unknown>
	) => unknown;
} = requireFromApp("next/dist/compiled/babel/core");
const compilerPlugin = requireFromApp.resolve("babel-plugin-react-compiler");

interface CompilerEvent {
	readonly detail?: {
		readonly options?: {
			readonly category?: string;
			readonly reason?: string;
			readonly loc?: { readonly start?: { readonly line?: number } } | null;
		};
	};
	readonly kind: string;
}

function bailouts(file: string): string[] {
	const events: CompilerEvent[] = [];
	babel.transformFileSync(path.join(REPO_ROOT, file), {
		babelrc: false,
		code: false,
		configFile: false,
		parserOpts: { plugins: ["typescript", "jsx"] },
		plugins: [
			[
				compilerPlugin,
				{
					environment: { enableNameAnonymousFunctions: false },
					logger: {
						logEvent: (_file: string, event: CompilerEvent) =>
							events.push(event),
					},
				},
			],
		],
	});
	return events
		.filter(
			(event) => event.kind === "CompileError" || event.kind === "CompileSkip"
		)
		.map((event) => {
			const options = event.detail?.options;
			const line = options?.loc?.start?.line ?? "?";
			return `line ${line}: ${options?.category ?? event.kind} ${options?.reason ?? ""}`.trim();
		});
}

const sourceFiles = SOURCE_DIRS.flatMap((dir) =>
	fs
		.readdirSync(path.join(REPO_ROOT, dir), { recursive: true })
		.map(String)
		.filter((file) => SOURCE_FILE.test(file) && !NOT_SOURCE.test(file))
		.map((file) => `${dir}/${file.split(path.sep).join("/")}`)
).sort();

describe("React Compiler coverage", () => {
	it("compiles every source file, or lists it in KNOWN_BAILOUTS", () => {
		const failing: Record<string, string[]> = {};
		for (const file of sourceFiles) {
			const reasons = bailouts(file);
			if (reasons.length > 0) {
				failing[file] = reasons;
			}
		}
		const unlisted = Object.fromEntries(
			Object.entries(failing).filter(([file]) => !(file in KNOWN_BAILOUTS))
		);
		const nowCompiling = Object.keys(KNOWN_BAILOUTS).filter(
			(file) => !(file in failing)
		);

		expect(unlisted, "the compiler skips these; fix the code it names").toEqual(
			{}
		);
		expect(
			nowCompiling,
			"these compile now, or are gone: delete them from KNOWN_BAILOUTS"
		).toEqual([]);
	}, 60_000);
});
