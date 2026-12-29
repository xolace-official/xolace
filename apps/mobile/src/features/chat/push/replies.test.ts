/** What becomes of a reply written on a notification that Xolace isn't known to have. */
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { message, NOW } from "../dev/fixtures";
import {
	chat,
	launch,
	ME,
	openedRiver,
	pass,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
	textsIn,
} from "../dev/phone";

const HOUR = 60 * 60_000;
const left = (
	clientId = "key",
	more: { conversationId?: string; text?: string; writtenAt?: number } = {}
) => {
	phone.replies.set(clientId, {
		clientId,
		conversationId: "river",
		owner: ME,
		text: "On my way",
		writtenAt: NOW.getTime(),
		...more,
	});
};
const sends = () => phone.send.mock.calls.map(([args]) => args);
const inRiver = async (app: Awaited<ReturnType<typeof launch>>) =>
	(await textsIn(app, "river")).at(-1);

describe("a reply left on the phone", () => {
	it("is sent by the app under its own key, and leaves nothing behind", async () => {
		left();
		const app = await launch(ME);
		expect(sends()).toEqual([
			expect.objectContaining({
				clerkUserId: ME,
				clientId: "key",
				conversationId: "river",
				text: "On my way",
			}),
		]);
		expect(phone.replies.size).toBe(0);
		expect(await inRiver(app)).toBe("On my way");
	});

	it("goes in the order they were written", async () => {
		left("one", { text: "One" });
		left("two", { text: "Two", writtenAt: NOW.getTime() + 1 });
		await launch(ME);
		await settle();
		expect(sends().map(({ text }) => text)).toEqual(["One", "Two"]);
	});

	it("waits in the chat while there is no connection, kept as any other message is", async () => {
		await openedRiver();
		server.online = false;
		left();
		const app = await launch(ME);
		expect(await inRiver(app)).toBe("On my way");
		expect(phone.replies.size).toBe(0);
		const later = await launch(ME);
		expect(await inRiver(later)).toBe("On my way");
	});

	it("isn't let go of until the phone has it in its database", async () => {
		await openedRiver();
		phone.writes = () => Promise.reject(new Error("The disk is full"));
		server.online = false;
		left();
		await launch(ME);
		expect(phone.replies.size).toBe(1);
		phone.writes = null;
		const app = await launch(ME);
		expect(await inRiver(app)).toBe("On my way");
		expect(phone.replies.size).toBe(0);
	});

	it("isn't sent for them a day later", async () => {
		left("key", { writtenAt: NOW.getTime() - 24 * HOUR });
		await launch(ME);
		expect(sends()).toEqual([]);
	});

	it("is taken over when it ends while the app runs, or as the app comes to the front", async () => {
		const app = await launch(ME);
		left("one");
		await app.replyEnds();
		expect(sends()).toHaveLength(1);
		await app.putInFront(false);
		left("two");
		await app.putInFront(true);
		expect(sends()).toHaveLength(2);
	});

	it("is one message, where the app has it already", async () => {
		server.online = false;
		left();
		const app = await launch(ME);
		left();
		await app.replyEnds();
		await app.comesBack();
		await pass(HOUR);
		expect(sends()).toHaveLength(1);
		expect(phone.replies.size).toBe(0);
	});
});

describe("the notice that nobody knows whether it was sent", () => {
	const leftWithNotice = () => {
		left();
		phone.replyNotices.add("key");
	};

	it("goes once the app has sent it, and not while it can't", async () => {
		server.online = false;
		leftWithNotice();
		const app = await launch(ME);
		expect(phone.replyNotices.has("key")).toBe(true);
		server.online = true;
		await app.update();
		await settle();
		expect(sends()).toHaveLength(1);
		expect(phone.replyNotices.size).toBe(0);
	});

	it("goes where the chat shows that it was sent all along", async () => {
		await openedRiver();
		const river = server.chats.river as ReturnType<typeof chat>;
		river.items = [
			{ ...message(99, true, "On my way", NOW.getTime()), clientId: "key" },
			...river.items,
		];
		leftWithNotice();
		await launch(ME);
		await settle();
		expect(phone.replyNotices.size).toBe(0);
	});

	it("stays where Xolace has refused it since: the chat says why", async () => {
		server.refuse = () => {
			throw new ConvexError({ code: "resting" });
		};
		leftWithNotice();
		await launch(ME);
		await settle();
		expect(sends()).toHaveLength(1);
		expect(phone.replyNotices.has("key")).toBe(true);
	});
});

describe("one that Xolace has refused since", () => {
	const refused = () => {
		server.refuse = () => {
			throw new ConvexError({ code: "resting" });
		};
	};

	it("stays below what was sent before it was written, though the phone hears of that later", async () => {
		await openedRiver();
		const river = server.chats.river as ReturnType<typeof chat>;
		const before = message(99, false, "Are you there?", NOW.getTime() - 1);
		refused();
		left();
		const app = await launch(ME);
		await settle();
		river.items = [before, ...river.items];
		expect((await textsIn(app, "river")).slice(-2)).toEqual([
			"Are you there?",
			"On my way",
		]);
	});

	it("isn't sent again where the phone was closed before it let go of it", async () => {
		await openedRiver();
		refused();
		left();
		await launch(ME);
		expect(sends()).toHaveLength(1);
		server.refuse = undefined;
		left();
		const app = await launch(ME);
		expect(sends()).toHaveLength(1);
		expect(await inRiver(app)).toBe("On my way");
	});

	it("stays refused where the phone can't save anything", async () => {
		await openedRiver();
		phone.writes = () => Promise.reject(new Error("The disk is full"));
		refused();
		left();
		const app = await launch(ME);
		await settle();
		server.refuse = undefined;
		await app.replyEnds();
		expect(sends()).toHaveLength(1);
	});

	it("isn't taken again after it was sent, where the phone can't save anything", async () => {
		phone.writes = () => Promise.reject(new Error("The disk is full"));
		server.online = false;
		left();
		const app = await launch(ME);
		await app.comesBack();
		expect(phone.replies.size).toBe(1);
		await app.replyEnds();
		expect(sends()).toHaveLength(1);
		expect(phone.replies.size).toBe(0);
	});
});

it("counts as a message in the kind of chat it is in", async () => {
	const huddle = chat("circle", "Circle");
	server.chats.circle = {
		...huddle,
		thread: { ...huddle.thread, kind: "huddle" },
	};
	await (await launch(ME)).connect();
	left("key", { conversationId: "circle" });
	await launch(ME);
	expect(phone.capture).toHaveBeenCalledWith("chat_message_sent", {
		kind: "huddle",
		queued_offline: false,
	});
});

describe("nobody else gets it", () => {
	it("when they sign out", async () => {
		const app = await launch(ME);
		left();
		await app.signedInAs(null);
		expect(phone.replies.size).toBe(0);
	});

	it("when they wrote it while they were being signed out", async () => {
		const app = await launch(ME);
		phone.deletes = (name) => {
			if (name === "xolace.chat-push") {
				left();
			}
		};
		await app.signedInAs(null);
		expect(phone.replies.size).toBe(0);
	});

	it("when someone else has signed in", async () => {
		left();
		await launch(SOMEONE_ELSE);
		expect(sends()).toEqual([]);
		expect(phone.replies.size).toBe(0);
	});

	it("and it goes with their chats when they are banned", async () => {
		const app = await launch(ME);
		left();
		server.banned = true;
		await app.update();
		expect(phone.replies.size).toBe(0);
		expect(sends()).toEqual([]);
	});
});
