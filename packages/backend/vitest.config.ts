import { loadEnv } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

const RUN_EVALS = process.env.RUN_EVALS === "1";

/**
 * A key set for a live eval must not let an ordinary test ask a model for real. Emptied, not
 * left out: a key exported in the shell reaches the tests unless something here replaces it.
 */
const NO_MODEL_KEYS = { ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "" };

export default defineConfig({
	test: {
		coverage: {
			include: ["convex/**/*.ts"],
			provider: "v8",
			reporter: ["text"],
			thresholds: {
				branches: 23,
				functions: 26,
				lines: 24,
				statements: 24,
			},
		},
		// vitest only exposes VITE_-prefixed vars by default; an empty prefix loads
		// everything from .env.test / .env.test.local into process.env.
		env: {
			...loadEnv("test", process.cwd(), ""),
			...(RUN_EVALS ? {} : NO_MODEL_KEYS),
		},
		// Default runtime. Tests needing convex-test opt in per-file with
		// `// @vitest-environment edge-runtime` as line 1 (the real backend has
		// pure-logic tests that rely on Node APIs, so the default stays `node`).
		environment: "node",
		exclude: [
			...configDefaults.exclude,
			...(RUN_EVALS ? [] : ["**/*.eval.test.ts"]),
		],
		include: ["convex/**/*.test.ts", "scripts/**/*.test.ts"],
		// Starts files about 12% faster than the default, forks.
		pool: "threads",
		retry: process.env.CI ? 1 : 0,
		// Silences console so edge-runtime workers have no log RPC to race
		// against teardown (TEST_LOGS=1 to see logs).
		setupFiles: ["./vitest.setup.ts"],
		// convex-test files take seconds each when several worktrees run suites at
		// once; vitest's 5 s default turned that load into failures.
		testTimeout: 30_000,
	},
});
