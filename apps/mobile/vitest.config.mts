import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: [
			{
				find: /^@\/(assets|modules)\//,
				replacement: `${path.resolve(import.meta.dirname)}/$1/`,
			},
			{
				find: /^@\//,
				replacement: `${path.resolve(import.meta.dirname, "src")}/`,
			},
		],
	},
	test: {
		environment: "node",
		include: [
			"src/**/*.test.ts",
			"release/**/*.test.ts",
			"scripts/**/*.test.ts",
		],
		// Files share a worker's module graph: halves the run (most of it was
		// re-importing RN stubs per file). A test that mutates module state must
		// reset it itself; checked with --sequence.shuffle.
		isolate: false,
		setupFiles: ["./vitest.setup.ts"],
	},
});
