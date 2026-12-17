/**
 * React Compiler coverage. The compiler skips a function it can't handle, with
 * no warning, and then that function re-renders unmemoized. The lint rules
 * that drop manual memoization (`no-manual-memo`) assume it doesn't skip, so
 * this compiles every source file the way a release Metro build does and fails
 * on any bailout that isn't listed below.
 *
 * Results are cached by file contents in node_modules/.cache, so after the
 * first run only changed files are compiled again.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MOBILE_ROOT = path.resolve(import.meta.dirname, "..");

// A file that bails today, and why. Fix the cause and delete the line; the
// test fails on a line whose file now compiles. Never add a line: change the
// code so the compiler can handle it (CODING_STANDARDS.md, "React").
const KNOWN_BAILOUTS: Record<string, string> = {
	"src/components/ui/heatmap-chart/tooltip.tsx":
		"a conditional as a computed object key",
	"src/features/achievements/arrival/arrival.tsx": "reads a ref during render",
	"src/features/app-lock/use-lock-settings.ts":
		"try/finally; a logical expression it cannot reorder",
	"src/features/care/bridge/use-bridge.ts":
		"conditional or optional chain inside try/catch",
	"src/features/coming-back/use-check-in.ts": "reads a ref during render",
	"src/features/coming-back/use-what-helped.ts": "try/finally",
	"src/features/connect/use-stream-snapshot.ts":
		"this value cannot be modified",
	"src/features/feedback/shake/use-feedback-shake.ts":
		"reads a ref during render",
	"src/features/feedback/use-feedback.ts": "try/finally",
	"src/features/first-run/skia-words.ts": "this value cannot be modified",
	"src/features/gifts/give/sign/use-signature.ts": "try/finally",
	"src/features/gifts/give/use-give.ts": "try without catch",
	"src/features/intake/founder-message/founder-marquee.tsx":
		"opts out with use no memo",
	"src/features/kindling/kindling-screen.tsx": "reads a ref during render",
	"src/features/kindling/use-trail.ts": "reads a ref during render",
	"src/features/letters/read/read-letter.tsx": "reads a ref during render",
	"src/features/letters/read/reader.tsx": "reads a ref during render",
	"src/features/letters/use-letters-data.ts":
		"conditional or optional chain inside try/catch",
	"src/features/pieces/card/failed-card.tsx": "passes a hook as a value",
	"src/features/pieces/sections/use-sections.ts": "try/finally",
	"src/features/pieces/use-pieces.ts": "try/finally",
	"src/features/plus/first-look/first-look-screen.tsx":
		"reads a ref during render",
	"src/features/plus/first-look/use-first-look.ts": "try without catch",
	"src/features/purchases/revenuecat-context.tsx":
		"conditional or optional chain inside try/catch",
	"src/features/quotes/background/use-ambient-sound.ts":
		"this value cannot be modified",
	"src/features/quotes/motion/use-quote-handlers.ts":
		"reads a ref during render",
	"src/features/reach-me-on/use-telegram-link.ts": "try/finally",
	"src/features/reflect/mirror/mirror-line.tsx": "reads a ref during render",
	"src/features/reflect/mirror/use-mirror-clock.ts":
		"cannot access variable before it is declared",
	"src/features/reflect/session/use-reflection-machine.ts":
		"try without catch; try/finally",
	"src/features/reflect/session/use-session.ts":
		"conditional or optional chain inside try/catch",
	"src/features/reflect/write/dictation/use-dictation-takes.ts":
		"reads a ref during render",
	"src/features/reflect/write/dictation/use-plus-dictation.ts":
		"throw inside try/catch; try/finally",
	"src/features/remember/topic/use-forget-topic.ts": "try/finally",
	"src/features/remember/use-remember.ts": "try/finally",
	"src/features/sit-with-this/swap/use-swap-sheet.ts": "try/finally",
	"src/features/talk/dev/fixture-talk.tsx": "try without catch",
	"src/features/talk/thread/talk-thread.tsx": "reads a ref during render",
	"src/features/talk/use-talk.ts":
		"conditional or optional chain inside try/catch",
	"src/features/talk/use-thread.ts": "??= assignment",
	"src/helpers/hooks/use-version-check.ts":
		"conditional or optional chain inside try/catch",
	"src/lib/audio/use-metering-recorder.ts":
		"conditional or optional chain inside try/catch",
	"src/lib/audio/use-playback.ts":
		"++ on a variable a closure captures; for loop with no test",
	"src/lib/haptics/breath.ts": "reads a ref during render",
	"src/lib/talk/use-voice-preview.ts":
		"conditional or optional chain inside try/catch",
	"src/providers/convex-provider.tsx": "passes a hook as a value",
	"src/providers/use-resilient-clerk-auth.ts":
		"for loop with no test or a non-variable init",
};

// No babel.config.js: Metro runs babel-preset-expo with these caller flags in a
// release iOS build, and app.config.ts's experiments.reactCompiler sets the last.
const METRO_CALLER = {
	bundler: "metro",
	isDev: false,
	isNodeModule: false,
	isServer: false,
	name: "metro",
	platform: "ios",
	supportsReactCompiler: true,
	supportsStaticESM: true,
};

const SOURCE_FILE = /\.tsx?$/;
const NOT_SOURCE = /\.(test\.tsx?|d\.ts)$/;
const CACHE_FILE = path.join(
	MOBILE_ROOT,
	"node_modules/.cache/react-compiler-coverage.json"
);

// The preset is expo's dependency, not ours (Bun's isolated linker).
const requireFromApp = createRequire(path.join(MOBILE_ROOT, "package.json"));
const requireFromExpo = createRequire(
	requireFromApp.resolve("expo/package.json")
);
const babel: {
	transformFileSync: (
		file: string,
		options: Record<string, unknown>
	) => { code?: string | null } | null;
} = requireFromExpo("@babel/core");
const presetPath = requireFromExpo.resolve("babel-preset-expo");
const requireFromPreset = createRequire(presetPath);
const TOOLCHAIN = ["babel-preset-expo", "babel-plugin-react-compiler"]
	.map((name) => `${name}@${requireFromPreset(`${name}/package.json`).version}`)
	.join(" ");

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

function compile(file: string, withCode: boolean) {
	const events: CompilerEvent[] = [];
	const result = babel.transformFileSync(path.join(MOBILE_ROOT, file), {
		babelrc: false,
		caller: METRO_CALLER,
		code: withCode,
		configFile: false,
		cwd: MOBILE_ROOT,
		presets: [
			[
				presetPath,
				{
					"react-compiler": {
						logger: {
							logEvent: (_file: string, event: CompilerEvent) =>
								events.push(event),
						},
					},
				},
			],
		],
	});
	return { code: result?.code ?? "", events };
}

function bailouts(file: string): string[] {
	return compile(file, false)
		.events.filter(
			(event) => event.kind === "CompileError" || event.kind === "CompileSkip"
		)
		.map((event) => {
			const options = event.detail?.options;
			const line = options?.loc?.start?.line ?? "?";
			return `line ${line}: ${options?.category ?? event.kind} ${options?.reason ?? ""}`.trim();
		});
}

function readCache(): Record<string, string[]> {
	try {
		const cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
		return cache.toolchain === TOOLCHAIN ? cache.files : {};
	} catch {
		return {};
	}
}

const sourceFiles = fs
	.readdirSync(path.join(MOBILE_ROOT, "src"), { recursive: true })
	.map(String)
	.filter((file) => SOURCE_FILE.test(file) && !NOT_SOURCE.test(file))
	.map((file) => `src/${file.split(path.sep).join("/")}`)
	.sort();

describe("React Compiler coverage", () => {
	it("compiles components in this setup", () => {
		const { code } = compile("src/components/shared/app-menu.tsx", true);
		expect(code).toContain("react/compiler-runtime");
	});

	it("compiles every source file, or lists it in KNOWN_BAILOUTS", () => {
		const cached = readCache();
		const results: Record<string, string[]> = {};
		for (const file of sourceFiles) {
			const hash = createHash("sha1")
				.update(fs.readFileSync(path.join(MOBILE_ROOT, file)))
				.digest("hex");
			results[`${file}#${hash}`] = cached[`${file}#${hash}`] ?? bailouts(file);
		}
		fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
		fs.writeFileSync(
			CACHE_FILE,
			JSON.stringify({ files: results, toolchain: TOOLCHAIN })
		);

		const failing: Record<string, string[]> = {};
		for (const [key, reasons] of Object.entries(results)) {
			if (reasons.length > 0) {
				failing[key.slice(0, key.lastIndexOf("#"))] = reasons;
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
		// A cold run compiles about 2,300 files: some 40 seconds on a laptop.
	}, 300_000);
});
