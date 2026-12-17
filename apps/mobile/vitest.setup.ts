/**
 * Loaded by every test file (see vitest.config.mts).
 *
 * react-native's entry point is Flow-typed and unparseable outside Metro, so
 * any unit test that reaches it transitively (e.g. store.ts ->
 * unified-storage.ts) fails to import. Stub the few native modules our
 * pure-logic tests touch.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { vi } from "vitest";

vi.mock("react-native", () => ({
	Platform: {
		OS: "ios",
		select: (spec: Record<string, unknown>) => spec.ios ?? spec.default,
	},
}));

// The app lock's screen privacy (`lib/screen-privacy`) reaches it from every lock test.
vi.mock("expo-screen-capture", () => ({
	allowScreenCaptureAsync: async () => undefined,
	disableAppSwitcherProtectionAsync: async () => undefined,
	enableAppSwitcherProtectionAsync: async () => undefined,
	preventScreenCaptureAsync: async () => undefined,
}));

vi.mock("expo-sqlite/kv-store", () => {
	const store = new Map<string, string>();
	return {
		default: {
			getItemSync: (name: string) => store.get(name) ?? null,
			removeItem: async (name: string) => void store.delete(name),
			setItem: async (name: string, value: string) =>
				void store.set(name, value),
		},
	};
});

// expo-linking's entry needs native modules; its launch-URL unwrapping is pure, so tests
// get the real one (`lib/router-path` reads links the way expo-router does).
vi.mock("expo-linking", async () => {
	const root = path.dirname(
		createRequire(import.meta.url).resolve("expo-linking/package.json")
	);
	const { unwrapDevLaunchURL } = await import(
		path.join(root, "build", "devLaunchURL.js")
	);
	return { unwrapDevLaunchURL };
});
