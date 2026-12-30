/** What someone writes while Xolace can't be reached, or is about to go: through the thread's hook. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { ACCEPTED, message, NOW } from "../dev/fixtures";
import {
	arrives,
	type Chat,
	type FakeFile,
	launch,
	ME,
	offlineAs,
	openedRiver,
	pass,
	phone,
	type Sent,
	SOMEONE_ELSE,
	server,
	settle,
	textsIn,
} from "../dev/phone";
import {
	caughtUp,
	type Draft,
	dropEdit,
	dropWords,
	forgetMessage,
	heard,
	inField,
	leaveEdit,
	NO_DRAFT,
	sendEdit,
	startEdit,
	unsentWords,
} from "./drafts";

type App = Awaited<ReturnType<typeof launch>>;
type Thread = Awaited<ReturnType<App["open"]>>;

/** Each leaves the field right after the one before it. */
const write = async (thread: Thread, ...texts: string[]) => {
	act(() => {
		for (const text of texts) {
			thread.result().actions.send(text);
		}
	});
	await settle();
};
const given = () => server.given.map(({ text }) => text);

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const TAP_TO_SEND = "tap to send";

/** Each message in the thread that hasn't been delivered, and what is said of it. */
const fates = (thread: Thread) => {
	const { state } = thread.result();
	return state.phase === "ready"
		? state.rows.flatMap((row) =>
				row.kind === "message" && (row.notSent || row.onItsWay)
					? [[row.text, row.notSent ?? row.onItsWay]]
					: []
			)
		: state.phase;
};
const rowOf = (thread: Thread, text: string) => {
	const { state } = thread.result();
	const rows = state.phase === "ready" ? state.rows : [];
	return rows.find((row) => row.kind === "message" && row.text === text);
};
const sendAgain = async (thread: Thread, text: string) => {
	const { id = "" } = rowOf(thread, text) ?? {};
	act(() => thread.result().actions.sendAgain(id));
	await settle();
};

/** They write these in River's chat with no connection, having opened it before. */
async function wroteOffline(...texts: string[]) {
	await openedRiver();
	const app = await offlineAs(ME);
	const thread = await app.open("river");
	await write(thread, ...texts);
	return { app, thread };
}
const refuse = (text: string, code: string, more = {}) => {
	server.refuse = (sent: Sent) => {
		if (sent.text === text) {
			throw new ConvexError({ code, ...more });
		}
	};
};
/** River's chat, stopped as the server refuses a message to it. */
const composerIs = (state: string) => {
	const { thread } = server.chats.river as Chat;
	thread.composer = { state: state as "can_send" };
};

describe("messages written offline", () => {
	it("send in order once Xolace can be reached, one at a time, after the app was closed too", async () => {
		await openedRiver();
		const offline = await offlineAs(ME);
		await write(await offline.open("river"), "one", "two");
		await write(await offline.open("river"), "three");
		expect(given()).toEqual([]);

		const app = await launch(ME);
		expect(await textsIn(app, "river")).toEqual([
			"Hi.",
			"Now is good.",
			"one",
			"two",
			"three",
		]);
		await app.comesBack();
		expect(given()).toEqual(["one", "two", "three"]);
		expect(await textsIn(app, "river")).toEqual([
			"Hi.",
			"Now is good.",
			"one",
			"two",
			"three",
		]);
	});
});

describe("a message that waits a day", () => {
	it("asks before it sends, and then goes under the same key", async () => {
		const { app, thread } = await wroteOffline("one");
		await pass(DAY - 1);
		expect(fates(thread)).toEqual([["one", "waiting"]]);
		await pass(1);
		expect(fates(thread)).toEqual([["one", TAP_TO_SEND]]);
		const { id } = rowOf(thread, "one") ?? {};

		await app.comesBack(thread);
		await pass(HOUR);
		expect(given()).toEqual([]);
		await sendAgain(thread, "one");
		expect(server.given).toMatchObject([{ clientId: id, text: "one" }]);
		thread.rerender(null);
		expect(fates(thread)).toEqual([]);
	});

	it("asks too when the day went by with the app closed", async () => {
		await wroteOffline("one");
		vi.setSystemTime(NOW.getTime() + DAY);
		await write(await (await offlineAs(ME)).open("river"), "two");
		const app = await launch(ME);
		await app.comesBack();
		expect(given()).toEqual(["two"]);
		expect(fates(await app.open("river"))).toEqual([["one", TAP_TO_SEND]]);
	});

	it("has another day once they ask, as the last to go", async () => {
		const { app, thread } = await wroteOffline("one");
		await pass(DAY);
		await write(thread, "two");
		await sendAgain(thread, "one");
		await pass(DAY - 1);
		expect(fates(thread)).toEqual([
			["two", "waiting"],
			["one", "waiting"],
		]);
		await app.comesBack(thread);
		expect(given()).toEqual(["two", "one"]);
	});

	it.each([
		["set forward by a day", DAY, []],
		["set back by an hour", -HOUR, []],
		["corrected by a minute", -60_000, ["one"]],
	])("on a clock %s", async (_, change, sentAlone) => {
		await wroteOffline("one");
		vi.setSystemTime(NOW.getTime() + change);
		const app = await launch(ME);
		await app.comesBack();
		expect(given()).toEqual(sentAlone);
		expect(fates(await app.open("river"))).toEqual(
			sentAlone.length > 0 ? [] : [["one", TAP_TO_SEND]]
		);
	});
});

describe("the same message, sent once", () => {
	it.each([
		["the chat has it by then", ""],
		["the phone has no copy of the chat to tell", "DELETE FROM cached_chats"],
	])(
		"though its answer was lost as the app closed, when %s",
		async (_, sql) => {
			const app = await openedRiver();
			server.losesAnswers = true;
			await write(await app.open("river"), "one");
			server.losesAnswers = false;
			(phone.files.get("chat.db") as FakeFile).sql.exec(sql);

			const next = await launch(ME);
			const texts = ["Hi.", "Now is good.", "one"];
			expect(await textsIn(next, "river")).toEqual(texts);
			expect(server.chats.river?.items).toHaveLength(3);
			const offline = await offlineAs(ME);
			expect(fates(await offline.open("river"))).toEqual([]);
		}
	);

	it("is let go once the chat has it, though a day went by with the app closed", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		server.losesAnswers = true;
		await write(thread, "one");
		thread.rerender(null);
		await settle();
		vi.setSystemTime(NOW.getTime() + DAY);
		const offline = await offlineAs(ME);
		expect(fates(await offline.open("river"))).toEqual([]);
		expect(await offline.onlyHere()).toEqual({ otherWords: false, unsent: 0 });
	});

	it("is let go though it was asked about before the phone heard that the chat has it", async () => {
		const app = await openedRiver();
		server.losesAnswers = true;
		await write(await app.open("river"), "one");
		(phone.files.get("chat.db") as FakeFile).sql.exec(
			"DELETE FROM cached_chats"
		);
		vi.setSystemTime(NOW.getTime() + DAY);
		const next = await offlineAs(ME);
		const thread = await next.open("river");
		expect(await next.onlyHere()).toMatchObject({ unsent: 1 });
		await next.comesBack(thread);
		expect(await next.onlyHere()).toEqual({ otherWords: false, unsent: 0 });
		expect(given()).toEqual(["one"]);
	});

	it("is let go once the chat has it, so it doesn't come back when the chat has moved on", async () => {
		const app = await openedRiver();
		server.losesAnswers = true;
		await write(await app.open("river"), "one");
		vi.setSystemTime(NOW.getTime() + DAY);
		const next = await launch(ME);
		await textsIn(next, "river");
		// More than this phone keeps of a chat.
		for (let more = 0; more < 60; more += 1) {
			arrives("river", `More ${more}`);
		}
		await next.update();
		await settle();
		expect(fates(await next.open("river"))).toEqual([]);
	});

	it("isn't handed to Convex twice while it is on its way", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		server.online = false;
		phone.notices = "nothing";
		await write(thread, "one", "two");
		await app.reopened();
		await pass(HOUR);
		expect(phone.send).toHaveBeenCalledOnce();
		await app.comesBack(thread);
		expect(phone.send).toHaveBeenCalledTimes(2);
		expect(given()).toEqual(["one", "two"]);
	});

	it("isn't handed to Convex before the app says it is offline, nor sent days later", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		server.online = false;
		phone.notices = "not connected";
		await write(thread, "one");
		expect(phone.send).not.toHaveBeenCalled();
		await pass(DAY);
		await app.comesBack(thread);
		expect(phone.send).not.toHaveBeenCalled();
		expect(fates(thread)).toEqual([["one", TAP_TO_SEND]]);
	});

	it("isn't given up on after a day while Convex has it", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		server.online = false;
		phone.notices = "nothing";
		await write(thread, "one", "two");
		await pass(DAY);
		expect(fates(thread)).toEqual([
			["one", "sending"],
			["two", TAP_TO_SEND],
		]);
	});
});

describe("a message the server refuses", () => {
	it.each([
		["ended", {}, "This chat has ended."],
		["blocked", {}, "This chat has ended."],
		["resting", {}, "This chat is resting."],
		["locked", {}, "Xolace has stopped messages in this chat."],
		["restricted", {}, "You can't send messages right now."],
		["IDEMPOTENCY_CONFLICT", {}, TAP_TO_SEND],
		["a code from a later server", {}, TAP_TO_SEND],
	])("%s: says why, and lets the next one go", async (code, more, reason) => {
		await wroteOffline("one", "two");
		refuse("one", code, more);
		const next = await launch(ME);
		await next.comesBack();
		expect(given()).toEqual(["one", "two"]);
		composerIs(code);
		expect(fates(await next.open("river"))).toEqual([["one", reason]]);
		// Read out after help, if that is open (#1378).
		expect(phone.announceAfterHelp.mock.calls).toEqual([
			[expect.stringContaining("Not sent. ")],
		]);
	});

	it("goes if they ask, once the resting chat it was refused in is back", async () => {
		await wroteOffline("one");
		refuse("one", "resting", {});
		const next = await launch(ME);
		await next.comesBack();
		const thread = await next.open("river");
		expect(fates(thread)).toEqual([["one", TAP_TO_SEND]]);
		server.refuse = undefined;
		await sendAgain(thread, "one");
		expect(given()).toEqual(["one", "one"]);
		expect(server.chats.river?.items[0]?.fallbackText).toBe("one");
	});

	it.each([
		["rate_limited", { retryAfter: 40_000 }, 40_000],
		["not_live", {}, 30_000],
		["banned", {}, 30_000],
		["wrong_account", {}, 30_000],
		["not_authenticated", {}, 30_000],
	])("%s: waits, and those behind it too", async (code, more, wait) => {
		const { app, thread } = await wroteOffline("one", "two");
		refuse("one", code, more);
		await app.comesBack(thread);
		expect(given()).toEqual(["one"]);
		expect(fates(thread)).toEqual([
			["one", "sending"],
			["two", "sending"],
		]);
		await pass(wait - 1);
		expect(given()).toEqual(["one"]);
		server.refuse = undefined;
		await pass(1);
		expect(given()).toEqual(["one", "one", "two"]);
	});

	it("goes three more times when the server fails, then is out of the way", async () => {
		const { app, thread } = await wroteOffline("one", "two");
		server.refuse = ({ text }) => {
			if (text === "one") {
				throw new Error("Server Error");
			}
		};
		await app.comesBack(thread);
		for (const wait of [2000, 10_000, 30_000]) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after another.
			await pass(wait);
		}
		expect(given()).toEqual(["one", "one", "one", "one", "two"]);
		thread.rerender(null);
		expect(fates(thread)).toEqual([["one", TAP_TO_SEND]]);
	});

	it("goes for good, unannounced, with a chat that isn't theirs any more", async () => {
		const { app, thread } = await wroteOffline("one");
		refuse("one", "chat_not_found");
		await app.comesBack(thread);
		expect(phone.announce).not.toHaveBeenCalled();
		// Until the server says so of the chat itself, which the open thread copies it from.
		expect((await app.onlyHere()).otherWords).toBe(true);
		const { river, ...others } = server.chats;
		server.chats = others;
		await app.update();
		expect(await app.onlyHere()).toEqual({ otherWords: false, unsent: 0 });
	});

	it("holds up no other chat", async () => {
		const { app, thread } = await wroteOffline("one");
		await write(thread, "two");
		refuse("one", "rate_limited", { retryAfter: 40_000 });
		server.online = true;
		await textsIn(app, "ash");
		await write(await app.open("ash"), "Hi Ash");
		await app.comesBack(thread);
		expect(given()).toEqual(expect.arrayContaining(["one", "Hi Ash"]));
		expect(given()).not.toContain("two");
	});

	it("stays below what came while they were out of the thread", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		server.online = false;
		await write(thread, "one");
		thread.unmount();
		arrives("river", "Still there?");
		refuse("one", "ended");
		// The news comes first, then the refusal.
		server.online = true;
		await app.update();
		await app.comesBack();
		arrives("river", "Take care.");
		await app.update();
		expect(await textsIn(app, "river")).toEqual([
			"Hi.",
			"Now is good.",
			"Still there?",
			"one",
			"Take care.",
		]);
		expect(await textsIn(await launch(ME), "river")).toContain("one");
	});
});

describe("a message refused in an archived chat, which the phone keeps no copy of", () => {
	/** They write it there, and it is on its way as `before` happens. */
	async function refusedAfter(before: () => void) {
		server.archived = ["river"];
		const app = await launch(ME);
		const thread = await app.open("river");
		await app.update();
		const answer = Promise.withResolvers<never>();
		phone.send.mockImplementationOnce(() => answer.promise);
		await write(thread, "bye");
		before();
		thread.rerender(null);
		await settle();
		answer.reject(new ConvexError({ code: "ended" }));
		await settle();
		thread.rerender(null);
		return { app, thread };
	}
	const lastIn = (thread: Thread) => {
		const { state } = thread.result();
		return state.phase === "ready" ? state.rows.at(-1) : undefined;
	};
	const previewIn = async (app: App) => {
		const { state } = (await app.inArchived()).result();
		return state.phase === "ready" ? state.rows[0]?.preview : undefined;
	};

	it.each([
		["at once", () => undefined],
		[
			"as the chat ends",
			() => {
				const { items } = server.chats.river as Chat;
				const createdAt = NOW.getTime() + 1000;
				items.unshift({ ...ACCEPTED, createdAt, ordinal: 3 });
			},
		],
	])("stays the last in it, and its row says so: %s", async (_, before) => {
		const { app, thread } = await refusedAfter(before);
		expect(lastIn(thread)).toMatchObject({
			notSent: "This chat has ended.",
			text: "bye",
		});
		expect(await previewIn(app)).toMatchObject({ kind: "notSent" });
		// Also in the next run, which has only what was kept of it.
		const next = await launch(ME);
		expect(lastIn(await next.open("river"))).toMatchObject({ text: "bye" });
		expect(await previewIn(next)).toMatchObject({ kind: "notSent" });
	});
});

describe("whose message it is", () => {
	it("is told to the server, and it goes with its person", async () => {
		const { app, thread } = await wroteOffline("one");
		await app.signedInAs(SOMEONE_ELSE);
		await app.comesBack(thread);
		await app.reopened();
		expect(given()).toEqual([]);
		const next = await launch(ME);
		await next.update();
		expect(given()).toEqual([]);

		await write(await next.open("river"), "two");
		expect(server.given).toMatchObject([{ clerkUserId: ME, text: "two" }]);
	});

	it("waits for a sender of their own, when someone else signs in over them", async () => {
		const app = await openedRiver();
		await app.signedInAs(SOMEONE_ELSE);
		await write(await app.open("river"), "one");
		await app.update();
		expect(given()).toEqual([]);
		await app.reopened();
		expect(server.given).toMatchObject([{ clerkUserId: SOMEONE_ELSE }]);
	});

	it("never sends one that the phone kept for someone else", async () => {
		await wroteOffline("one", "two");
		const { sql } = phone.files.get("chat.db") as FakeFile;
		sql.exec(
			`UPDATE outbox SET clerk_user_id = '${SOMEONE_ELSE}' WHERE value LIKE '%"one"%'`
		);
		const app = await launch(ME);
		await app.comesBack();
		expect(given()).toEqual(["two"]);
		expect(sql.prepare("SELECT * FROM outbox").all()).toEqual([]);
	});
});

describe("what they wrote outlives the copy of the chats", () => {
	const table = () => (phone.files.get("chat.db") as FakeFile).sql;

	it("when chat is switched off, and sends once it is back", async () => {
		await wroteOffline("one");
		server.online = true;
		server.live = false;
		const app = await launch(ME);
		await pass(HOUR);
		expect(given()).toEqual([]);
		server.live = true;
		await app.update();
		expect(given()).toEqual(["one"]);
	});

	it.each([
		["another version's", "PRAGMA user_version = 99"],
		["damaged", "UPDATE cached_inbox SET rows = '{'"],
	])("when the copy is %s", async (_, breaks) => {
		await wroteOffline("one");
		table().exec(breaks);
		await (await launch(ME)).comesBack();
		expect(given()).toEqual(["one"]);
	});

	it("when the database won't open this time", async () => {
		await wroteOffline("one");
		phone.sqlcipher = false;
		await launch(ME);
		phone.sqlcipher = true;
		await (await launch(ME)).comesBack();
		expect(given()).toEqual(["one"]);
	});

	it("but not what they deleted, though the phone was full as they wrote it", async () => {
		await openedRiver();
		arrives("river", "Still there?");
		const app = await openedRiver();
		phone.writes = (sql) => {
			if (sql.includes("INTO read_points")) {
				throw new Error("database or disk is full");
			}
		};
		server.online = false;
		await app.update();
		const thread = await app.open("river");
		act(() => {
			thread.result().actions.send("one");
		});
		await settle();
		const { id = "" } = rowOf(thread, "one") ?? {};
		act(() => thread.result().actions.deleteNotSent(id));
		await settle();
		phone.writes = null;
		await (await launch(ME)).comesBack();
		expect(given()).toEqual([]);
	});

	it("though this build can't read one of them, which it leaves for one that can", async () => {
		await wroteOffline("one", "two", "three");
		table().exec(`UPDATE outbox SET value = '{' WHERE value LIKE '%"one"%'`);
		table().exec(`UPDATE outbox SET version = 99 WHERE value LIKE '%"two"%'`);
		await (await launch(ME)).comesBack();
		expect(given()).toEqual(["three"]);
		expect(table().prepare("SELECT version FROM outbox").all()).toEqual([
			{ version: 1 },
			{ version: 99 },
		]);
	});
});

it("is written before the phone has read what waits, and sends after that", async () => {
	await wroteOffline("one");
	phone.opening = [];
	server.online = true;
	const app = await launch(ME);
	const thread = await app.open("river");
	expect(thread.result().state.phase).toBe("loading");
	for (const open of phone.opening) {
		open();
	}
	await settle();
	expect(given()).toEqual(["one"]);
});

describe("what a sign-out would delete for good", () => {
	it("counts each message that could still send", async () => {
		const { app } = await wroteOffline("One", "Two");
		expect(await app.onlyHere()).toEqual({ otherWords: false, unsent: 2 });
		await pass(DAY);
		expect(await app.onlyHere()).toEqual({ otherWords: false, unsent: 2 });
	});

	it("doesn't count one the server refused for good, but knows it is there", async () => {
		const { app } = await wroteOffline("One", "Two");
		refuse("Two", "ended");
		await app.comesBack();
		expect(await app.onlyHere()).toEqual({ otherWords: true, unsent: 0 });
	});

	it("knows of what they are still writing", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		const field = (own: string) =>
			act(() =>
				thread.result().actions.changeDraft((draft) => ({ ...draft, own }))
			);
		field(" ");
		expect(await app.onlyHere()).toEqual({ otherWords: false, unsent: 0 });
		field("I wanted to");
		expect(await app.onlyHere()).toEqual({ otherWords: true, unsent: 0 });
	});

	it("knows of a blocked message only once they have changed it: the server has the rest", async () => {
		const blocked = message(3, true, "Call me");
		server.chats.river?.items.unshift(blocked);
		const app = await openedRiver();
		const thread = await app.open("river");
		const change = (next: (draft: Draft) => Draft) =>
			act(() => thread.result().actions.changeDraft(next));
		change((draft) =>
			startEdit(draft, { itemId: blocked.itemId, text: "Call me" })
		);
		expect(await app.onlyHere()).toEqual({ otherWords: false, unsent: 0 });
		change((draft) => heard(draft, "Write to me", blocked.itemId));
		expect(await app.onlyHere()).toEqual({ otherWords: true, unsent: 0 });
	});

	it("knows of an edit that the server didn't take", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		const { itemId } = message(1, true, "");
		act(() =>
			thread
				.result()
				.actions.changeDraft((draft) =>
					sendEdit(draft, itemId, { text: "At nine" })
				)
		);
		expect(await app.onlyHere()).toEqual({ otherWords: true, unsent: 0 });
	});

	it("knows of nothing once they have deleted what they were writing", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		const change = (next: (draft: Draft) => Draft) =>
			act(() => thread.result().actions.changeDraft(next));
		change(() => ({
			...startEdit(OWN_WORDS, { itemId: ACCEPTED.itemId, text: "Call me" }),
			replyTo: ACCEPTED.itemId,
		}));
		expect(await app.onlyHere()).toEqual({ otherWords: true, unsent: 0 });
		change(dropWords);
		expect(await app.onlyHere()).toEqual({ otherWords: false, unsent: 0 });
		expect(thread.result().actions.draft()).toEqual(NO_DRAFT);
	});
});

const OWN_WORDS = heard(NO_DRAFT, "I was going to", "own");

describe("what they were writing, once none of it can be sent", () => {
	const { itemId } = ACCEPTED;
	const edit = (draft: Draft, text = "Call me") =>
		startEdit(draft, { itemId, text });
	const changed = (draft: Draft) => heard(edit(draft), "Write to me", itemId);

	it("is an open edit and the draft that waits behind it", () => {
		expect(unsentWords(changed(OWN_WORDS))).toBe(
			"I was going to\n\nWrite to me"
		);
		expect(unsentWords(OWN_WORDS)).toBe("I was going to");
		expect(unsentWords(NO_DRAFT)).toBe("");
	});

	it("is an edit they had left too, which nothing else shows", () => {
		const left = leaveEdit(changed(NO_DRAFT));
		expect(unsentWords(left)).toBe("Write to me");
		expect(unsentWords(dropWords(left))).toBe("");
	});

	it("isn't a message they tapped Edit on and never changed, open or left", () => {
		expect(unsentWords(edit(NO_DRAFT))).toBe("");
		expect(unsentWords(leaveEdit(edit(OWN_WORDS)))).toBe("I was going to");
		const spaced = heard(edit(NO_DRAFT), "Call me ", itemId);
		expect(unsentWords(spaced)).toBe("");
	});

	it("isn't a change they opened as it was being sent and left alone, once it is through", () => {
		const said = { ...message(4, true, "At nine"), place: 4 };
		const opened = startEdit(OWN_WORDS, {
			itemId: said.itemId,
			original: "At eight",
			text: "At nine",
			theyHaveIt: true,
		});
		expect(unsentWords(caughtUp(opened, [said]))).toBe("I was going to");
		expect(unsentWords(leaveEdit(caughtUp(opened, [said])))).toBe(
			"I was going to"
		);
		// Not before it is, nor what they made of it since.
		const asWas = {
			...message(4, true, "At eight"),
			edit: { editId: "edit" as never, text: "At nine" },
		};
		expect(unsentWords(caughtUp(opened, [asWas]))).toContain("At nine");
		const since = heard(opened, "At ten", said.itemId);
		expect(unsentWords(caughtUp(since, [said]))).toContain("At ten");
	});

	it("isn't one that another phone has changed since they left it unchanged", () => {
		const again = edit(leaveEdit(edit(NO_DRAFT)), "Call me at nine");
		expect(inField(again).text).toBe("Call me at nine");
		expect(unsentWords(again)).toBe("");
		// What they did change is theirs, whatever the message says by now.
		const theirs = edit(leaveEdit(changed(NO_DRAFT)), "Call me at nine");
		expect(inField(theirs).text).toBe("Write to me");
	});

	it("leaves nothing behind of an edit that was given up, or of a deleted message", () => {
		const left = leaveEdit(edit(NO_DRAFT));
		const nothing = { ...NO_DRAFT, from: {} };
		expect(dropEdit(left, itemId)).toEqual(nothing);
		expect(forgetMessage(edit(NO_DRAFT), itemId)).toEqual({
			...nothing,
			sentEdits: {},
		});
	});

	it("leaves, deleted, an edit that has its own place under its message", () => {
		const sent = sendEdit(OWN_WORDS, itemId, { text: "At nine" });
		expect(dropWords(sent)).toEqual({
			...NO_DRAFT,
			sentEdits: { [itemId]: { text: "At nine" } },
		});
	});
});
