/** A chat that was taken from them: the other person blocked them, though nothing says so. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { message } from "../dev/fixtures";
import {
	type App,
	type Chat,
	launch,
	ME,
	namesIn,
	offlineAs,
	openedRiver,
	phone,
	server,
	settle,
	textsIn,
} from "../dev/phone";

type Screen = Awaited<ReturnType<App["open"]>>;

const isWriting = async (thread: Screen, own: string) => {
	act(() =>
		thread.result().actions.changeDraft((draft) => ({ ...draft, own }))
	);
	await settle();
};
const taken = (id: string) => {
	server.chats = Object.fromEntries(
		Object.entries(server.chats).filter(([one]) => one !== id)
	);
	server.archived = server.archived.filter((one) => one !== id);
};
const news = async (app: App, thread: Screen) => {
	thread.rerender(null);
	await app.update();
};
const NOTHING = { otherWords: false, unsent: 0 };

describe("a chat taken from them while they have it open", () => {
	it("says that it is gone, and gives back what they hadn't sent", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		taken("river");
		await news(app, thread);
		expect(thread.result().state).toMatchObject({
			left: "I was going to",
			phase: "gone",
		});
		expect(phone.announce).toHaveBeenLastCalledWith(
			"This chat is no longer available",
			{ queue: true }
		);
		// Still there to copy, though this phone keeps it no longer.
		await news(app, thread);
		expect(await app.onlyHere()).toEqual(NOTHING);
		expect(thread.result().state).toMatchObject({ left: "I was going to" });
	});

	it("gives back a message and an edit that weren't sent too, before what they were writing", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		act(() =>
			thread.result().actions.changeDraft((draft) => ({
				...draft,
				sentEdits: {
					mine: { refusal: { reason: "edit_too_late" }, text: "At ten" },
				},
			}))
		);
		server.refuse = () => {
			throw new ConvexError({ code: "resting" });
		};
		act(() => thread.result().actions.send("Are you there?"));
		await isWriting(thread, "I was going to");
		taken("river");
		await news(app, thread);
		expect(thread.result().state).toMatchObject({
			left: "Are you there?\n\nAt ten\n\nI was going to",
		});
	});

	it("gives back a message whose refusal comes before the news", async () => {
		await openedRiver();
		const app = await offlineAs(ME);
		const thread = await app.open("river");
		act(() => thread.result().actions.send("Are you there?"));
		await settle();
		server.refuse = () => {
			throw new ConvexError({ code: "chat_not_found" });
		};
		await app.comesBack(thread);
		taken("river");
		await news(app, thread);
		expect(phone.announce).toHaveBeenLastCalledWith(
			"This chat is no longer available",
			{ queue: true }
		);
		expect(thread.result().state).toMatchObject({ left: "Are you there?" });
		expect(await app.onlyHere()).toEqual(NOTHING);
	});

	it("gives back what this phone forgot before the screen heard", async () => {
		server.archived = ["river"];
		const app = await launch(ME);
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		await app.update();
		taken("river");
		await app.update();
		expect(await app.onlyHere()).toEqual(NOTHING);
		await news(app, thread);
		expect(thread.result().state).toMatchObject({ left: "I was going to" });
	});

	it("says so though the thread is just being asked for as of the next minute", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		phone.minute = 60_000;
		server.lateMinute = 60_000;
		await news(app, thread);
		// The last answer stays on the screen until the next comes.
		expect(thread.result().state.phase).toBe("ready");
		taken("river");
		await news(app, thread);
		const gone = { left: "I was going to", phase: "gone" };
		expect(thread.result().state).toMatchObject(gone);
		server.lateMinute = undefined;
		await news(app, thread);
		expect(thread.result().state).toMatchObject(gone);
	});

	it("gives back a message and an edit that were still being checked, once each", async () => {
		const at = server.chats.river as Chat;
		at.items = [
			{ ...message(5, true, "Are you there?"), state: "pending" },
			{
				...message(4, true, "At nine"),
				edit: { editId: "edit" as never, text: "At ten" },
			},
			{ ...message(3, true, "Hello?"), state: "pending" },
			...at.items,
		];
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		taken("river");
		await news(app, thread);
		const left = "Hello?\n\nAre you there?\n\nAt ten\n\nI was going to";
		expect(thread.result().state).toMatchObject({ left });
		await news(app, thread);
		expect(thread.result().state).toMatchObject({ left });
	});

	it("doesn't give back what was delivered, or what this phone still had twice", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		// It took the message, but this phone never heard.
		server.losesAnswers = true;
		act(() => thread.result().actions.send("Are you there?"));
		await settle();
		const at = server.chats.river as Chat;
		const [asked, ...before] = at.items;
		const edit = { editId: "edit" as never, text: "At ten" };
		const blocked = { reason: "threat", text: "It wasn't sent." } as const;
		at.items = [
			{ ...(asked as Chat["items"][number]), state: "pending" },
			message(9, true, "Hello?"),
			{ ...message(8, true, "At nine"), edit },
			{ ...message(7, true, "At six"), edit: { ...edit, blocked } },
			...before,
		];
		const { itemId } = message(8, true, "At nine");
		act(() =>
			thread.result().actions.changeDraft((draft) => ({
				...draft,
				sentEdits: { [itemId]: { text: "At eleven" } },
			}))
		);
		await news(app, thread);
		taken("river");
		await news(app, thread);
		expect(thread.result().state).toMatchObject({
			left: "Are you there?\n\nAt eleven",
		});
	});

	it("tells it from one that was never theirs", async () => {
		const app = await launch(ME);
		const { state } = (await app.open("nowhere")).result();
		expect(state.phase).toBe("gone");
		expect(state).not.toHaveProperty("left");
	});
});

describe("what they wrote in a chat that was taken from them", () => {
	it("goes with the copy of it, once the server says so and not before", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		thread.unmount();
		taken("river");
		const offline = await offlineAs(ME);
		expect(await textsIn(offline, "river")).not.toBe("gone");
		expect((await offline.onlyHere()).otherWords).toBe(true);
		await offline.comesBack();
		await offline.update();
		expect(await offline.onlyHere()).toEqual(NOTHING);
		expect(await namesIn(offline)).toEqual(["Ash"]);
		expect(await textsIn(offline, "river")).toBe("gone");
	});

	it("goes with what waited to be sent there, and holds up no other chat", async () => {
		await textsIn(await openedRiver(), "ash");
		const app = await offlineAs(ME);
		for (const id of ["river", "ash"]) {
			// biome-ignore lint/performance/noAwaitInLoops: written one after another.
			const thread = await app.open(id);
			act(() => thread.result().actions.send(`to ${id}`));
			await settle();
		}
		expect((await app.onlyHere()).unsent).toBe(2);
		taken("river");
		server.refuse = ({ conversationId }) => {
			if (conversationId === "river") {
				throw new Error("not theirs");
			}
		};
		await app.comesBack();
		await app.update();
		expect(await app.onlyHere()).toEqual(NOTHING);
		expect(server.chats.ash?.items[0]?.parts[0]?.text).toBe("to ash");
	});

	it("stays in one they archived, until that is taken too", async () => {
		server.archived = ["river"];
		const app = await launch(ME);
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		thread.unmount();
		await app.update();
		expect((await app.onlyHere()).otherWords).toBe(true);
		// No other chat has any news.
		taken("river");
		await app.update();
		expect(await app.onlyHere()).toEqual(NOTHING);
	});

	it("stays while the server can't say", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		thread.unmount();
		taken("river");
		server.threadFails = true;
		await app.update();
		expect((await app.onlyHere()).otherWords).toBe(true);
		server.threadFails = false;
		await app.update();
		expect(await app.onlyHere()).toEqual(NOTHING);
	});
});
