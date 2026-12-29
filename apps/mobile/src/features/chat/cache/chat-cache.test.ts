/** What a phone keeps of someone's chats, through the hooks the screens use. */
import { describe, expect, it, vi } from "vitest";
import { message, NOW, saidAbove } from "../dev/fixtures";
import {
	arrives,
	type Chat,
	chat,
	type FakeFile,
	KEYED,
	launch,
	leftBehind,
	ME,
	namesIn,
	offlineAs,
	openedRiver,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
	textsIn,
} from "../dev/phone";
import type { ServerItem } from "../item-text";

describe("offline", () => {
	it("shows Connect and the chats opened before, and asks and marks nothing", async () => {
		await openedRiver();
		phone.markRead.mockClear();
		server.asked = [];
		const app = await offlineAs(ME);
		expect(await namesIn(app)).toEqual(["River", "Ash"]);
		expect(await textsIn(app, "river")).toEqual(["Hi.", "Now is good."]);
		expect(await textsIn(app, "ash")).toBe("loading");
		expect(server.asked).toEqual([]);
		expect(phone.markRead).not.toHaveBeenCalled();
	});

	it("says that earlier messages need a connection, but not at the start of a chat", async () => {
		const texts = Array.from({ length: 60 }, (_, n) => `m${n + 1}`);
		server.chats.long = chat("long", "Wren", ...texts);
		const online = await openedRiver();
		await textsIn(online, "long");
		const app = await offlineAs(ME);
		expect(await textsIn(app, "long")).toEqual(texts.slice(-50));
		const above = async (id: string) =>
			saidAbove((await app.open(id)).result().state);
		expect(await above("long")).toBe("Connect to see earlier messages");
		expect(await above("river")).toBeUndefined();
	});

	it("says it of a chat from the old chat too, and at its start that there are none", async () => {
		const texts = Array.from({ length: 60 }, (_, n) => `m${n + 1}`);
		const carriedOver = (id: string, ...said: string[]) => {
			const made = chat(id, "Wren", ...said);
			server.chats[id] = {
				...made,
				thread: { ...made.thread, historyBeforeFlip: true },
			};
		};
		carriedOver("long", ...texts);
		carriedOver("short", "Hi.");
		carriedOver("empty");
		const online = await openedRiver();
		await textsIn(online, "long");
		await textsIn(online, "short");
		await textsIn(online, "empty");
		const app = await offlineAs(ME);
		const above = async (id: string) =>
			saidAbove((await app.open(id)).result().state);
		expect(await above("long")).toBe("Connect to see earlier messages");
		expect(await above("short")).toBe("Earlier messages aren't available");
		expect(await above("empty")).toBe("Earlier messages aren't available");
	});

	it("never says Read from memory: either of them may have turned receipts off since", async () => {
		const river = server.chats.river as Chat;
		server.chats.river = {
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
		for (let n = 1; n <= 21; n += 1) {
			server.chats[`c${n}`] = chat(`c${n}`, `Chat ${n}`, `text ${n}`);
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
	it("goes by the clock for a restriction in this phone's copy, until the server has answered", async () => {
		const river = server.chats.river as Chat;
		const restricted = (until: number) => {
			river.thread = {
				...river.thread,
				composer: { state: "restricted", until },
			};
		};
		restricted(30_000);
		await openedRiver();
		// They start the app once it is over, connected, and the server is yet to say so.
		phone.minute = 60_000;
		server.lateMinute = 60_000;
		const app = await launch(ME);
		const thread = await app.open("river");
		expect(thread.result().state).toMatchObject({ phase: "ready" });
		expect(thread.result().state).not.toHaveProperty("closed.title");
		// What the server says goes, whatever this phone's clock does.
		restricted(30_001);
		server.lateMinute = undefined;
		await app.update();
		thread.rerender(null);
		expect(thread.result().state).toHaveProperty("closed.title");
	});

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
		server.chats.river.items.pop();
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
		const river = server.chats.river as Chat;
		const [newest] = river.items;
		server.chats.river = {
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
		const river = server.chats.river as Chat;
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
		const river = server.chats.river as Chat;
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

	it("asks again about their own edit that was still being checked", async () => {
		const river = server.chats.river as Chat;
		const mine = message(3, true, "Old");
		const editId = "x" as NonNullable<ServerItem["edit"]>["editId"];
		river.items.unshift({ ...mine, edit: { editId, text: "Call me" } });
		await openedRiver();
		const blocked = {
			reason: "threat" as const,
			text: "It reads as a threat.",
		};
		river.items[0] = { ...mine, edit: { blocked, editId, text: "Call me" } };
		await launch(ME);
		const offline = await offlineAs(ME);
		const { state } = (await offline.open("river")).result();
		expect(state.phase === "ready" && state.rows.at(-1)).toMatchObject({
			unsentEdit: { reason: "It reads as a threat." },
		});
	});

	it("drops a chat that the live inbox no longer lists", async () => {
		const app = await openedRiver();
		server.chats = { ash: server.chats.ash as Chat };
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
			[
				{
					clerkUserId: ME,
					conversationId: "river",
					queued: false,
					throughItemId: "item-3",
				},
			],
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

	it("holds for what was being saved, when the next person's own database won't open", async () => {
		const app = await openedRiver();
		const { promise: held, resolve: finish } = Promise.withResolvers<void>();
		phone.writes = () => held;
		server.unread.river = 1;
		await app.update();
		server.online = false;
		await app.signedInAs(SOMEONE_ELSE);
		phone.secureLocked = true;
		finish();
		await settle();
		expect(await namesIn(app)).toBe("loading");
		expect(await textsIn(app, "river")).toBe("loading");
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
		server.chats = { wren: chat("wren", "Wren", "Welcome.") };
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
		server.chats.ash = chat("ash", "Ash", "Not yours");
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
		expect(await namesIn(app)).toEqual(["River", "Ash"]);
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
