import convexPlugin from "@convex-dev/eslint-plugin";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
	{ ignores: ["convex/_generated/**"] },
	{
		files: ["convex/**/*.ts"],
		languageOptions: {
			parser: tseslint.parser,
			parserOptions: {
				project: "./tsconfig.json",
				tsconfigRootDir: import.meta.dirname,
			},
		},
	},
	...convexPlugin.configs.recommended,
	{
		files: ["convex/**/*.ts"],
		rules: {
			"@convex-dev/explicit-table-ids": "warn",
			"@convex-dev/no-duplicate-indexes": "warn",
			// auth.config.ts must read process.env (it is not a
			// function module, so the typed `env` from defineApp is unavailable), and
			// the real backend reads process.env in ~22 modules.
			"@convex-dev/no-process-env": "off",
		},
	},
]);
