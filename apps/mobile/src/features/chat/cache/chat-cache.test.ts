/**
 * What a phone keeps of someone's chats: through the hooks the screens use, on a fake server that
 * can go away, and a fake phone whose files and key store outlive the app.
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type FunctionReference, getFunctionName } from "convex/server";
import { act } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { INBOX, message, NOW, THREAD } from "../dev/fixtures";
import type { ServerItem } from "../item-text";

interface FakeFile {
	key?: string;
	sql: DatabaseSync;
}

const phone = vi.hoisted(() => ({
	/** When the key store gives the key out. */
	accessible: undefined as string | undefined,
	/** The app's open database connections. */
	connections: new Set<unknown>(),
	files: new Map<string, unknown>(),
	/** The file stays, though nothing has it open. */
	keepsFiles: false,
	markRead: vi.fn(),
	/** Databases wait here to open while it is set. */
	opening: null as Array<() => void> | null,
	os: "ios",
	report: vi.fn(),
	secure: new Map<string, string>(),
	/** Before it is first unlocked after a restart. */
	secureLocked: false,
	sqlcipher: true,
	tap: vi.fn(),
}));

interface Chat {
	items: ServerItem[];
	thread: typeof THREAD;
}
const server = vi.hoisted(() => ({
	asked: [] as string[],
	/** Answers to one-off queries wait here while it is set. */
	held: null as Array<() => void> | null,
	live: true,
	online: true,
}));
let chats: Record<string, Chat>;

const upTo = (items: ServerItem[], limit: number) => items.slice(0, limit);

/** What the server says now; it throws at anything but `status` while chat is off. */
function answer(query: unknown, args: unknown) {
	if (args === "skip" || !server.online) {
		return;
	}
	const [, name] = getFunctionName(query as FunctionReference<"query">).split(
		":"
	);
	if (name === "status") {
		return { live: server.live };
	}
	if (!server.live) {
		throw new Error(`${name} was asked while chat is off`);
	}
	const { conversationId = "", paginationOpts } = args as {
		conversationId?: string;
		paginationOpts?: { numItems: number };
	};
	const chat = chats[conversationId];
	switch (name) {
		case "inbox":
			return Object.values(chats).map(({ items, thread }) => ({
				...INBOX[0],
				conversationId: thread.conversationId,
				counterpart: thread.counterpart,
				lastItem: items[0] ?? null,
				lastItemRead: true,
				revision: thread.revision,
			}));
		case "items":
			return {
				isDone: (chat?.items.length ?? 0) <= (paginationOpts?.numItems ?? 0),
				page: upTo(chat?.items ?? [], paginationOpts?.numItems ?? 0),
			};
		case "thread":
			return chat?.thread ?? null;
		default:
			return;
	}
}

const statusOf = (page?: { isDone: boolean }) => {
	if (!page) {
		return "LoadingFirstPage";
	}
	return page.isDone ? "Exhausted" : "CanLoadMore";
};

vi.mock("convex/react", async () => {
	const { useMemo } = await import("react");
	/** The same answer keeps its identity, as Convex's does. */
	const useAnswer = (query: unknown, args: unknown) => {
		const now = JSON.stringify({ is: answer(query, args) });
		return useMemo(() => JSON.parse(now).is, [now]);
	};
	return {
		useConvex: () => ({
			query: (query: unknown, args: { conversationId?: string }) => {
				server.asked.push(args.conversationId ?? "");
				const now = answer(query, args);
				return new Promise((resolve) => {
					if (server.held) {
						server.held.push(() => resolve(now));
					} else if (server.online) {
						resolve(now);
					}
				});
			},
		}),
		useMutation: (mutation: FunctionReference<"mutation">) =>
			getFunctionName(mutation).endsWith(":markRead")
				? phone.markRead
				: vi.fn(),
		usePaginatedQuery: (
			query: unknown,
			args: unknown,
			{ initialNumItems }: { initialNumItems: number }
		) => {
			const page = useAnswer(
				query,
				args === "skip"
					? args
					: {
							...(args as object),
							paginationOpts: { numItems: initialNumItems },
						}
			);
			return {
				loadMore: vi.fn(),
				results: page?.page ?? [],
				status: statusOf(page),
			};
		},
		useQueries: (
			queries: Partial<Record<string, { args: unknown; query: unknown }>>
		) => ({
			inbox: useAnswer(queries.inbox?.query, queries.inbox?.args ?? "skip"),
		}),
		useQuery: (query: unknown, args: unknown = {}) => useAnswer(query, args),
	};
});

const KEYED = /^PRAGMA key = "x'[0-9a-f]{64}'"$/;

vi.mock("expo-sqlite", () => ({
	defaultDatabaseDirectory: "/SQLite",
	deleteDatabaseAsync: (name: string) => {
		// Neither platform deletes a database that is still open.
		if (
			phone.connections.size > 0 ||
			phone.keepsFiles ||
			!phone.files.delete(name)
		) {
			return Promise.reject(new Error("E_SQLITE_DELETE_DATABASE"));
		}
		return Promise.resolve();
	},
	openDatabaseAsync: async (name: string) => {
		await new Promise<void>((resolve) => {
			if (phone.opening) {
				phone.opening.push(resolve);
			} else {
				resolve();
			}
		});
		const file = (phone.files.get(name) ?? {
			sql: new DatabaseSync(":memory:"),
		}) as FakeFile;
		phone.files.set(name, file);
		let key: string | undefined;
		const connection = {};
		phone.connections.add(connection);
		const unlocked = () => {
			if (!phone.connections.has(connection)) {
				throw new Error("the database is closed");
			}
			// SQLCipher would go on in the clear.
			if (!key) {
				throw new Error("the database was used before it had its key");
			}
			file.key ??= key;
			if (file.key !== key) {
				throw new Error("file is not a database");
			}
			return file.sql;
		};
		return {
			closeAsync: () => {
				phone.connections.delete(connection);
				return Promise.resolve();
			},
			execAsync: async (sql: string) => {
				if (KEYED.test(sql)) {
					key = sql;
				} else {
					await unlocked().exec(sql);
				}
			},
			getAllAsync: async (sql: string) => await unlocked().prepare(sql).all(),
			getFirstAsync: async (sql: string) => {
				if (sql === "PRAGMA cipher_version") {
					return phone.sqlcipher ? { cipher_version: "4" } : null;
				}
				return (await unlocked().prepare(sql).get()) ?? null;
			},
			runAsync: async (sql: string, ...values: SQLInputValue[]) =>
				await unlocked()
					.prepare(sql)
					.run(...values),
		};
	},
}));
vi.mock("expo-secure-store", () => ({
	AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: "once unlocked, on this phone only",
	deleteItemAsync: (name: string) => {
		phone.secure.delete(name);
		return Promise.resolve();
	},
	getItemAsync: (name: string) =>
		phone.secureLocked
			? Promise.reject(new Error("Interaction is not allowed"))
			: Promise.resolve(phone.secure.get(name) ?? null),
	setItemAsync: (
		name: string,
		value: string,
		options?: { keychainAccessible?: string }
	) => {
		phone.secure.set(name, value);
		phone.accessible = options?.keychainAccessible;
		return Promise.resolve();
	},
}));
vi.mock("expo-file-system", () => ({
	File: class {
		readonly exists: boolean;
		constructor(_: string, name: string) {
			this.exists = phone.files.has(name);
		}
	},
}));
vi.mock("react-native", () => ({
	AppState: {
		addEventListener: () => ({ remove: () => undefined }),
		currentState: "active",
	},
	Linking: {},
	Platform: {
		get OS() {
			return phone.os;
		},
	},
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("@/lib/navigation-gate", () => ({ useNavigationHeld: () => false }));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ tap: phone.tap }));
vi.mock("@/lib/announce", () => ({ announce: vi.fn() }));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => !server.online,
	useOffline: () => !server.online,
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	MINUTE_MS: 60_000,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/day-clock", () => ({ useLocalNow: () => NOW }));
vi.unmock("@/features/chat/cache/chat-db");
vi.mock("expo-crypto", () => ({
	getRandomBytes: (size: number) =>
		globalThis.crypto.getRandomValues(new Uint8Array(size)),
	randomUUID: () => globalThis.crypto.randomUUID(),
}));
vi.mock("@sentry/react-native", () => ({ captureMessage: phone.report }));
vi.mock("../mounted", () => ({ CHAT_V1_MOUNTED: true }));

/** Lets everything on its way land: nothing here waits for a clock. */
const settle = () =>
	act(() => new Promise<void>((resolve) => setImmediate(resolve)));

/** Starts the app for this person, or signed out. Files and keys are as the last run left them. */
async function launch(userId: string | null) {
	vi.resetModules();
	// What the last run had open closed with it.
	phone.connections.clear();
	const { useChatLocalData } = await import("./use-chat-local-data");
	const { useCatchUp } = await import("./use-catch-up");
	const { useChatList } = await import("../list/use-chat-list");
	const { useThread } = await import("../thread/use-thread");

	const root = renderHook(useChatLocalData, userId);
	onTestFinished(root.unmount);
	const mountHost = () => renderHook(() => useCatchUp(), null);
	let host = userId === null ? null : mountHost();
	onTestFinished(() => host?.unmount());
	await settle();
	const mounted = async <R>(hook: () => R) => {
		const screen = renderHook(hook, null);
		onTestFinished(screen.unmount);
		await settle();
		return screen;
	};
	return {
		connect: async () => (await mounted(useChatList)).result().state,
		open: (id: string) => mounted(() => useThread(id)),
		/** The server has taken a new session's token: the root gate mounts everything anew. */
		reopened: async () => {
			host?.unmount();
			host = mountHost();
			await settle();
		},
		signedInAs: async (next: string | null) => {
			root.rerender(next);
			await settle();
		},
		/** The server's news reaches what is mounted. */
		update: async () => {
			host?.rerender(null);
			await settle();
		},
	};
}
type App = Awaited<ReturnType<typeof launch>>;

async function textsIn(app: App, id: string) {
	const thread = await app.open(id);
	const { state } = thread.result();
	thread.unmount();
	return state.phase === "ready"
		? state.rows.flatMap((row) => (row.kind === "message" ? [row.text] : []))
		: state.phase;
}
const namesIn = async (app: App) => {
	const state = await app.connect();
	return state.phase === "ready"
		? state.rows.map((row) => row.name)
		: state.phase;
};

const chat = (id: string, name: string, ...texts: string[]): Chat => ({
	items: texts.map((text, n) => message(n + 1, false, text)).reverse(),
	thread: {
		...THREAD,
		conversationId: id as typeof THREAD.conversationId,
		counterpart: { nameShown: name },
	},
});

/** Someone else writes: the chat's newest item, and its `revision`, move on. */
function arrives(id: string, text: string) {
	const { items, thread } = chats[id] ?? chat(id, id);
	chats[id] = {
		items: [message(items.length + 1, false, text), ...items],
		thread: { ...thread, revision: thread.revision + 1 },
	};
}

const ME = "user_me";
const SOMEONE_ELSE = "user_else";

/** They open Connect and River's chat, then close the app. */
async function openedRiver() {
	const app = await launch(ME);
	await app.connect();
	await textsIn(app, "river");
	return app;
}

beforeEach(() => {
	vi.resetAllMocks();
	phone.files.clear();
	phone.secure.clear();
	phone.accessible = undefined;
	phone.connections.clear();
	phone.keepsFiles = false;
	phone.opening = null;
	phone.secureLocked = false;
	phone.sqlcipher = true;
	phone.os = "ios";
	phone.markRead.mockResolvedValue(null);
	server.asked = [];
	server.held = null;
	server.live = true;
	server.online = true;
	chats = {
		ash: chat("ash", "Ash", "Morning."),
		river: chat("river", "River", "Hi.", "Now is good."),
	};
});

/** What the next person to hold the phone could find: the database, or a key to one. */
const leftBehind = () => [...phone.files.keys(), ...phone.secure.keys()];

/** The app closes, and opens where nothing can be reached. */
async function offlineAs(userId: string) {
	server.online = false;
	return await launch(userId);
}

describe("offline", () => {
	it("shows Connect and the chats opened before, and asks and marks nothing", async () => {
		await openedRiver();
		phone.markRead.mockClear();
		server.asked = [];
		const app = await offlineAs(ME);
		expect(await namesIn(app)).toEqual(["Ash", "River"]);
		expect(await textsIn(app, "river")).toEqual(["Hi.", "Now is good."]);
		expect(await textsIn(app, "ash")).toBe("loading");
		expect(server.asked).toEqual([]);
		expect(phone.markRead).not.toHaveBeenCalled();
	});

	it("says that earlier messages need a connection, but not at the start of a chat", async () => {
		const texts = Array.from({ length: 60 }, (_, n) => `m${n + 1}`);
		chats.long = chat("long", "Wren", ...texts);
		const online = await openedRiver();
		await textsIn(online, "long");
		const app = await offlineAs(ME);
		expect(await textsIn(app, "long")).toEqual(texts.slice(-50));
		const cutShort = async (id: string) =>
			(await app.open(id)).result().state.cutShort;
		expect(await cutShort("long")).toBe(true);
		expect(await cutShort("river")).toBe(false);
	});

	it("never says Read from memory: either of them may have turned receipts off since", async () => {
		const river = chats.river as Chat;
		chats.river = {
			items: [message(3, true, "Thank you."), ...river.items],
			thread: { ...river.thread, theirReadOrdinal: 3 },
		};
		await openedRiver();
		const app = await offlineAs(ME);
		const list = await app.connect();
		const thread = (await app.open("river")).result().state;
		expect(JSON.stringify([list, thread])).not.toContain('"read"');
		expect(JSON.stringify(list)).toContain('"sent"');
		expect(JSON.stringify(thread)).toContain('"sent"');
	});

	it("keeps the 20 chats opened last", async () => {
		vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
		onTestFinished(() => {
			vi.useRealTimers();
		});
		for (let n = 1; n <= 21; n += 1) {
			chats[`c${n}`] = chat(`c${n}`, `Chat ${n}`, `text ${n}`);
		}
		const online = await launch(ME);
		for (let n = 1; n <= 21; n += 1) {
			vi.setSystemTime(NOW.getTime() + n);
			// biome-ignore lint/performance/noAwaitInLoops: opened one after another.
			await textsIn(online, `c${n}`);
		}
		const app = await offlineAs(ME);
		expect(await textsIn(app, "c1")).toBe("loading");
		expect(await textsIn(app, "c2")).toEqual(["text 2"]);
		expect(await textsIn(app, "c21")).toEqual(["text 21"]);
	});
});

describe("opening a chat", () => {
	it.each(["constructor", "toString", "__proto__"])(
		"by a link that says %s finds no chat, with or without a connection",
		async (linkId) => {
			await openedRiver();
			expect(await textsIn(await launch(ME), linkId)).toBe("gone");
			expect(await textsIn(await offlineAs(ME), linkId)).toBe("loading");
		}
	);
});

describe("catching up", () => {
	it("replaces the whole of a chat that moved on while the app was closed, and asks for no other", async () => {
		const before = await openedRiver();
		await textsIn(before, "ash");
		arrives("river", "Still there?");
		// Taken down since, by Xolace.
		chats.river.items.pop();
		server.asked = [];
		await launch(ME);
		expect(new Set(server.asked)).toEqual(new Set(["river"]));

		const app = await offlineAs(ME);
		expect(await textsIn(app, "river")).toEqual([
			"Now is good.",
			"Still there?",
		]);
		expect(await textsIn(app, "ash")).toEqual(["Morning."]);
	});

	it("sees an older message go, by the revision alone", async () => {
		const app = await openedRiver();
		const river = chats.river as Chat;
		const [newest] = river.items;
		chats.river = {
			items: [newest as ServerItem],
			thread: { ...river.thread, revision: river.thread.revision + 1 },
		};
		await app.update();
		expect(await textsIn(await offlineAs(ME), "river")).toEqual([
			"Now is good.",
		]);
	});

	it("never puts an older answer over a newer one", async () => {
		const app = await openedRiver();
		const held: Array<() => void> = [];
		const landAll = async () => {
			for (const land of held.splice(0)) {
				land();
			}
			await settle();
		};
		server.held = held;
		arrives("river", "Still there?");
		await app.update();
		await landAll();
		// The first request has its items by now, but they are still on their way.
		arrives("river", "I'll be here.");
		await textsIn(app, "river");
		await landAll();
		server.held = null;
		expect((await textsIn(await offlineAs(ME), "river")).at(-1)).toBe(
			"I'll be here."
		);
	});

	it("follows what the check decided on their own message, which moves no revision", async () => {
		const river = chats.river as Chat;
		const mine = { ...message(3, true, "Hi again"), ordinal: undefined };
		river.items.unshift({ ...mine, state: "pending" });
		const app = await openedRiver();
		river.items[0] = {
			...mine,
			blocked: { reason: "threat", text: "It reads as a threat." },
			state: "blocked",
		};
		await app.update();
		const offline = await offlineAs(ME);
		const { state } = (await offline.open("river")).result();
		expect(state.phase === "ready" && state.rows.at(-1)).toMatchObject({
			blocked: { reason: "It reads as a threat." },
		});
	});

	it("asks again about their own message that was still being checked, though a newer one came after it", async () => {
		const river = chats.river as Chat;
		const mine = { ...message(3, true, "Hi again"), ordinal: undefined };
		river.items.unshift(message(4, false, "Hey."), {
			...mine,
			state: "pending",
		});
		await openedRiver();
		river.items[1] = {
			...mine,
			blocked: { reason: "threat", text: "It reads as a threat." },
			state: "blocked",
		};
		await launch(ME);
		const offline = await offlineAs(ME);
		const { state } = (await offline.open("river")).result();
		expect(state.phase === "ready" && state.rows).toContainEqual(
			expect.objectContaining({
				blocked: expect.objectContaining({ reason: "It reads as a threat." }),
			})
		);
	});

	it("drops a chat that the live inbox no longer lists", async () => {
		const app = await openedRiver();
		chats = { ash: chats.ash as Chat };
		await app.update();
		const offline = await offlineAs(ME);
		expect(await namesIn(offline)).toEqual(["Ash"]);
		expect(await textsIn(offline, "river")).toBe("loading");
	});

	it("isn't an arrival, and marks as read only what the server gave", async () => {
		await openedRiver();
		server.online = false;
		const app = await launch(ME);
		const thread = await app.open("river");
		phone.markRead.mockClear();
		arrives("river", "Still there?");
		server.online = true;
		thread.rerender(null);
		await settle();
		const { state } = thread.result();
		expect(state.phase === "ready" && state.rows.at(-1)).toMatchObject({
			text: "Still there?",
		});
		expect(state.unseen).toBe(0);
		expect(phone.tap).not.toHaveBeenCalled();
		expect(phone.markRead.mock.calls).toEqual([
			[{ conversationId: "river", throughItemId: "item-3" }],
		]);
	});
});

describe("the wipe", () => {
	it("leaves nothing once they are signed out, however that came", async () => {
		const app = await openedRiver();
		expect(leftBehind()).toHaveLength(2);
		await app.signedInAs(null);
		expect(leftBehind()).toEqual([]);
		server.online = false;
		expect(await namesIn(app)).toBe("loading");
		expect(await textsIn(app, "river")).toBe("loading");
	});

	it("comes before someone else's chats, with no sign-out between", async () => {
		const app = await openedRiver();
		await app.signedInAs(SOMEONE_ELSE);
		// Until the server takes the new token, Convex still gives the last person's answers.
		arrives("river", "For your eyes only");
		await app.update();
		server.online = false;
		expect(await namesIn(app)).toBe("loading");
		expect(await textsIn(app, "river")).toBe("loading");
		const next = await launch(SOMEONE_ELSE);
		expect(await namesIn(next)).toBe("loading");
		expect(await textsIn(next, "river")).toBe("loading");
		expect(await namesIn(await launch(ME))).toBe("loading");
	});

	it("reaches chats that were still being read from the phone", async () => {
		await openedRiver();
		server.online = false;
		phone.opening = [];
		const app = await launch(ME);
		await app.signedInAs(null);
		for (const open of phone.opening) {
			open();
		}
		await settle();
		expect(await namesIn(app)).toBe("loading");
		expect(await textsIn(app, "river")).toBe("loading");
		expect(leftBehind()).toEqual([]);
	});

	it.each([
		["signed out", null],
		["as someone else", SOMEONE_ELSE],
	])("catches up when the app opens %s", async (_, next) => {
		await openedRiver();
		server.online = false;
		const app = await launch(next);
		expect(await namesIn(app)).toBe("loading");
		expect(await textsIn(app, "river")).toBe("loading");
		expect(await namesIn(await launch(ME))).toBe("loading");
	});

	it.each([
		["after a sign-out", [null, SOMEONE_ELSE]],
		["with no sign-out between", [SOMEONE_ELSE]],
	])("keeps the next person's own chats, %s", async (_, sessions) => {
		const app = await openedRiver();
		for (const session of sessions) {
			// biome-ignore lint/performance/noAwaitInLoops: one session after another.
			await app.signedInAs(session);
		}
		chats = { wren: chat("wren", "Wren", "Welcome.") };
		await app.reopened();
		await textsIn(app, "wren");
		const offline = await offlineAs(SOMEONE_ELSE);
		expect(await namesIn(offline)).toEqual(["Wren"]);
		expect(await textsIn(offline, "wren")).toEqual(["Welcome."]);
		expect(await textsIn(offline, "river")).toBe("loading");
	});

	it("drops what was still on its way to the person before", async () => {
		const app = await openedRiver();
		server.held = [];
		arrives("river", "For your eyes only");
		await app.update();
		await app.signedInAs(null);
		await app.signedInAs(ME);
		// What the last session's screens still show doesn't count either.
		chats.ash = chat("ash", "Ash", "Not yours");
		await app.update();
		for (const land of server.held) {
			land();
		}
		await settle();
		server.held = null;
		const offline = await offlineAs(ME);
		expect(await namesIn(offline)).toBe("loading");
		expect(await textsIn(offline, "river")).toBe("loading");
	});

	it("leaves nothing readable when the file can't be deleted, says so without a word of it, and tries again", async () => {
		const app = await openedRiver();
		phone.keepsFiles = true;
		await app.signedInAs(null);
		expect([...phone.secure.keys()]).toEqual([]);
		expect(phone.report.mock.calls).toEqual([
			["Chat's data on this phone wasn't all deleted", "error"],
		]);
		const next = await offlineAs(SOMEONE_ELSE);
		expect(await namesIn(next)).toBe("loading");
		expect(await textsIn(next, "river")).toBe("loading");

		phone.keepsFiles = false;
		await launch(null);
		expect(leftBehind()).toEqual([]);
	});
});

describe("the key", () => {
	it("is new for each database, and never leaves this phone", async () => {
		const keyOf = () => (phone.files.get("chat.db") as FakeFile).key;
		const app = await openedRiver();
		const first = keyOf();
		expect(first).toMatch(KEYED);
		expect(phone.accessible).toBe("once unlocked, on this phone only");
		await app.signedInAs(null);
		await openedRiver();
		expect(keyOf()).toMatch(KEYED);
		expect(keyOf()).not.toBe(first);
	});
});

describe("a database that can't be used", () => {
	it.each<[string, () => void]>([
		["has lost its key", () => phone.secure.clear()],
		[
			"is damaged",
			() => {
				const file = phone.files.get("chat.db") as FakeFile;
				file.sql.exec("UPDATE cached_chats SET chat = '{'");
			},
		],
		[
			"is another version's",
			() => {
				const file = phone.files.get("chat.db") as FakeFile;
				file.sql.exec("PRAGMA user_version = 99");
			},
		],
	])("is filled again from the server when it %s", async (_, breaks) => {
		await openedRiver();
		breaks();
		server.online = false;
		expect(await namesIn(await launch(ME))).toBe("loading");
		// Made anew at once, not at the next start.
		expect(phone.report).not.toHaveBeenCalled();
		server.online = true;
		await openedRiver();
		const app = await offlineAs(ME);
		expect(await namesIn(app)).toEqual(["Ash", "River"]);
		expect(await textsIn(app, "river")).toEqual(["Hi.", "Now is good."]);
	});

	it("is left alone while iOS keeps its key locked", async () => {
		await openedRiver();
		phone.secureLocked = true;
		await launch(ME);
		phone.secureLocked = false;
		expect(await textsIn(await offlineAs(ME), "river")).toEqual([
			"Hi.",
			"Now is good.",
		]);
	});

	it("is filled again on Android when its key can't be read, which there is for good", async () => {
		phone.os = "android";
		await openedRiver();
		phone.secureLocked = true;
		arrives("river", "Still there?");
		await openedRiver();
		phone.secureLocked = false;
		expect(await textsIn(await offlineAs(ME), "river")).toEqual([
			"Hi.",
			"Now is good.",
			"Still there?",
		]);
	});

	it("is said to be out of use, without a word of it, when it won't open", async () => {
		phone.sqlcipher = false;
		await openedRiver();
		expect(phone.report.mock.calls).toEqual([
			["Chat's database on this phone didn't open", "warning"],
		]);
	});

	it("is never written in the clear, by a build without SQLCipher", async () => {
		phone.sqlcipher = false;
		await openedRiver();
		const { sql } = phone.files.get("chat.db") as FakeFile;
		expect(sql.prepare("SELECT * FROM sqlite_master").all()).toEqual([]);
	});
});

describe("while chat is off", () => {
	it("holds, asks for nothing, and keeps nothing to show offline", async () => {
		await openedRiver();
		server.live = false;
		server.asked = [];
		const app = await launch(ME);
		expect(await namesIn(app)).toBe("holding");
		expect(await textsIn(app, "river")).toBe("holding");
		expect(server.asked).toEqual([]);
		const offline = await offlineAs(ME);
		expect(await namesIn(offline)).toBe("loading");
		expect(await textsIn(offline, "river")).toBe("loading");
	});
});
