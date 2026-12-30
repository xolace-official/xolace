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

// Every lock test reaches the native screen-capture gate; its own test unmocks it.
vi.mock("@/lib/screen-privacy/screen-privacy", () => ({
	followLock: () => undefined,
	showPrivateScreens: () => undefined,
}));

// The chat database is native; without one the chats are kept in memory. Its own test unmocks it.
vi.mock("@/features/chat/cache/chat-db", () => ({
	deleteChatDb: () => Promise.resolve(),
	forgetChatKey: () => Promise.resolve(),
	openChatDb: () => Promise.reject(new Error("No database in tests")),
}));

// So is the key store that the push code's credential is in. Its own test unmocks it.
vi.mock("@/features/chat/push/credential", () => ({
	forgetCredential: () => Promise.resolve(),
	takeUpCredential: () => Promise.resolve(),
}));

// And what native push code leaves on the phone. The fake phone has its own.
vi.mock("@/modules/chat-push", () => ({
	clearReplyNotices: () => undefined,
	dropReplies: () => undefined,
	onReplyEnded: () => () => undefined,
	repliesLeftBy: () => [],
	setOpenChat: () => undefined,
	showsMessages: () => false,
	wipeReplies: () => undefined,
}));

// One for every file: they share a worker's modules, so whichever loads a module
// that uses it first decides which mock that module keeps.
vi.mock("expo-crypto", () => ({
	randomUUID: () => globalThis.crypto.randomUUID(),
}));

vi.mock("expo-sqlite/kv-store", () => {
	const store = new Map<string, string>();
	return {
		default: {
			getItemSync: (name: string) => store.get(name) ?? null,
			removeItem: (name: string) => {
				store.delete(name);
				return Promise.resolve();
			},
			setItem: (name: string, value: string) => {
				store.set(name, value);
				return Promise.resolve();
			},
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
