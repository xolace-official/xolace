/** Xolace takes chat off someone's account, and may give it back (§8.4). */
import { ConvexError } from "convex/values";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { message, REQUESTS } from "../dev/fixtures";
import {
	type App,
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

type Screen = Awaited<ReturnType<App["open"]>>;
const NOTHING = { otherWords: false, unsent: 0 };
const BANNED = { phase: "banned" };

const isWriting = async (thread: Screen, own: string) => {
	act(() =>
		thread.result().actions.changeDraft((draft) => ({ ...draft, own }))
	);
	await settle();
};
const says = async (thread: Screen, text: string) => {
	act(() => thread.result().actions.send(text));
	await settle();
};
const bans = async (
	app: App,
	...screens: { rerender: (p: null) => void }[]
) => {
	server.banned = true;
	for (const screen of screens) {
		screen.rerender(null);
	}
	await app.update();
};
const lifts = async (
	app: App,
	...screens: { rerender: (p: null) => void }[]
) => {
	server.banned = false;
	for (const screen of screens) {
		screen.rerender(null);
	}
	await app.update();
};

describe("a ban", () => {
	it("leaves nothing of their chats on the phone, unsent words included", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		thread.unmount();
		expect(leftBehind()).not.toEqual([]);
		await bans(app);
		expect(leftBehind()).toEqual([]);
		expect(await app.onlyHere()).toEqual(NOTHING);
		expect((await app.connect()).phase).toBe("banned");
		const later = await offlineAs(undefined);
		expect((await later.cantReach()).offers()).toBe(false);
		expect(leftBehind()).toEqual([]);
	});

	it("is found as the phone comes back, which until then still reads what it kept", async () => {
		await openedRiver();
		server.banned = true;
		const app = await offlineAs(ME);
		const thread = await app.open("river");
		expect(await textsIn(app, "river")).toEqual(["Hi.", "Now is good."]);
		await says(thread, "Are you there?");
		server.refuse = () => {
			throw new ConvexError({ code: "banned" });
		};
		await app.comesBack(thread);
		await app.update();
		expect(leftBehind()).toEqual([]);
		expect(await app.onlyHere()).toEqual(NOTHING);
		// Not told of the message by itself: the whole of chat is gone, and says why.
		expect(phone.announce).not.toHaveBeenCalled();
		expect(thread.result().state).toMatchObject({
			left: "Are you there?",
			phase: "banned",
		});
	});

	it("isn't undone by what was still on its way", async () => {
		await openedRiver();
		const { items, thread } = server.chats
			.river as (typeof server.chats)[string];
		server.chats.river = {
			items: [message(3, false, "One more."), ...items],
			thread: { ...thread, revision: thread.revision + 1 },
		};
		server.held = [];
		const app = await launch(ME);
		expect(server.held).not.toEqual([]);
		const late = server.held;
		await bans(app);
		server.held = null;
		for (const answer of late) {
			answer();
		}
		await settle();
		expect(leftBehind()).toEqual([]);
	});

	it("gives back the words of the chat they have open, in its place", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		await bans(app, thread);
		expect(thread.result().state).toMatchObject({
			left: "I was going to",
			phase: "banned",
		});
		expect(phone.announce).not.toHaveBeenCalled();
		// One opened from a link has none, and says nothing of the chat.
		expect((await app.open("river")).result().state).toMatchObject(BANNED);
		expect((await app.open("river")).result().state).not.toHaveProperty("left");
	});

	it("gives them back though the phone forgot them before the screen heard", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		await bans(app);
		expect(await app.onlyHere()).toEqual(NOTHING);
		thread.rerender(null);
		expect(thread.result().state).toMatchObject({ left: "I was going to" });
	});

	it("gives them back though that chat was taken from them just before", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		// An archived one is watched by itself, and that can hear before the wipe does.
		server.archived = ["river"];
		await app.update();
		server.banned = true;
		act(() => {
			for (const heard of server.watching) {
				heard();
			}
		});
		await app.update();
		thread.rerender(null);
		expect(thread.result().state).toMatchObject({ left: "I was going to" });
	});

	it.each(["before", "after"])(
		"gives back the words of a saved chat, for one found as they come back (%s it opens again)",
		async (when) => {
			await openedRiver();
			const offline = await offlineAs();
			const saved = await (await offline.cantReach()).open("river");
			await isWriting(saved, "I was going to");
			server.banned = true;
			await offline.comesBack(saved);
			await offline.signedInAs(ME);
			if (when === "before") {
				await offline.reopened("/");
				await offline.update();
				expect(leftBehind()).toEqual([]);
				await offline.goes("/today");
			} else {
				await offline.reopened();
				await offline.update();
			}
			expect(phone.routes).toEqual([
				{
					params: { conversationId: "river", reopened: "1" },
					pathname: "/chat/[conversationId]",
				},
			]);
			saved.unmount();
			const thread = await offline.open("river", { reopened: true });
			expect(thread.result().state).toMatchObject({
				left: "I was going to",
				phase: "banned",
			});
			expect(phone.announce).not.toHaveBeenCalled();
		}
	);

	it("opens nothing here again while the server hasn't said it is lifted", async () => {
		const app = await openedRiver();
		await bans(app);
		server.online = false;
		await app.reopened();
		expect(leftBehind()).toEqual([]);
	});

	it("stands in the place of every screen a link can open", async () => {
		server.banned = true;
		const app = await launch(ME);
		expect(await app.connect()).toMatchObject(BANNED);
		expect((await app.inArchived()).result().state).toMatchObject(BANNED);
		expect((await app.openXolacer("ash")).result().state).toEqual(BANNED);
		expect((await app.inRoster()).result().state).toEqual(BANNED);
		expect((await app.openRequest("one")).result().state).toEqual(BANNED);
		expect((await app.inWhatsNew()).result()).toBeUndefined();
		await app.openWaiting("one");
		expect(phone.went).toContain("back");
	});

	it("closes what they were rating or reporting, with nothing sent", async () => {
		server.ratings = { river: { rises: false } };
		const app = await openedRiver();
		const rating = await app.openRating("river");
		const report = await app.openReport({ conversationId: "river" });
		const page = await app.openReport({ xolacerProfileId: "ash" });
		await bans(app, rating, report, page);
		expect(rating.result().state.phase).toBe("gone");
		expect(report.result().state.phase).toBe("gone");
		expect(page.result().state.phase).toBe("gone");
		expect(phone.rate).not.toHaveBeenCalled();
		expect(phone.tell).not.toHaveBeenCalled();
	});

	it("says where to write, and when the phone can't", async () => {
		server.banned = true;
		const { emailSupport } = (await (await launch(ME)).inConnect()).result()
			.actions;
		await emailSupport();
		expect(phone.openURL).toHaveBeenLastCalledWith(
			"mailto:support@xolaceinc.com"
		);
		expect(phone.toast).not.toHaveBeenCalled();
		phone.openURL.mockRejectedValueOnce(new Error("No activity"));
		await emailSupport();
		expect(phone.toast).toHaveBeenLastCalledWith("No mail app found");
	});

	it("keeps nothing of a run that starts under it", async () => {
		await openedRiver();
		server.banned = true;
		const app = await launch(ME);
		await app.update();
		expect(leftBehind()).toEqual([]);
	});

	it("comes before the one-time intro", async () => {
		server.intro = { hadOldChats: true, seen: false };
		server.banned = true;
		expect(await (await launch(ME)).connect()).toMatchObject(BANNED);
	});
});

describe("a ban that is lifted", () => {
	it("gives chat back under them, and what they write then is sent and kept", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await isWriting(thread, "I was going to");
		await bans(app, thread);
		await lifts(app, thread);
		expect(await namesIn(app)).toEqual(expect.arrayContaining(["River"]));
		expect(thread.result().state.phase).toBe("ready");
		// What the ban deleted stays deleted.
		expect(thread.result().actions.draft()).toMatchObject({ own: "" });
		await says(thread, "I'm back.");
		await app.update();
		expect(server.given).toMatchObject([
			{ clerkUserId: ME, text: "I'm back." },
		]);
		expect(leftBehind()).not.toEqual([]);
		const later = await offlineAs(ME);
		expect(await namesIn(later)).toEqual(expect.arrayContaining(["River"]));
	});

	it("shows no request from before it, on a screen that stayed or one that opens", async () => {
		phone.minute = REQUESTS[0].requestExpiresAt - 60_000;
		server.requests = [...REQUESTS];
		const app = await openedRiver();
		const card = await app.openRequest(REQUESTS[0].requestId);
		expect(card.result().state.phase).toBe("ready");
		await bans(app, card);
		server.requests = [];
		// Chat is back, and the server is still to say what waits.
		server.requestsLate = true;
		await lifts(app, card);
		expect(card.result().state.phase).toBe("loading");
		const next = await app.openRequest(REQUESTS[0].requestId);
		expect(next.result().state.phase).toBe("loading");
		server.requestsLate = false;
		card.rerender(null);
		expect(card.result().state.phase).toBe("gone");
	});

	it("isn't confused by one that comes again", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await bans(app, thread);
		await lifts(app, thread);
		await isWriting(thread, "Again");
		await bans(app, thread);
		expect(leftBehind()).toEqual([]);
		await lifts(app, thread);
		await says(thread, "Still here.");
		expect(server.given).toMatchObject([{ text: "Still here." }]);
	});
});

describe("someone else, on the phone of someone banned", () => {
	it("starts with nothing, and the screens of the last one write nothing for them", async () => {
		const app = await openedRiver();
		const thread = await app.open("river");
		await bans(app, thread);
		await app.signedInAs(null);
		await app.signedInAs(SOMEONE_ELSE);
		// What the server last said of the other one doesn't close theirs.
		expect(leftBehind()).not.toEqual([]);
		server.banned = false;
		await app.reopened();
		await isWriting(thread, "Mine");
		expect(await app.onlyHere()).toEqual(NOTHING);
		expect(await namesIn(app)).toEqual(expect.arrayContaining(["River"]));
		await app.signedInAs(null);
		expect(leftBehind()).toEqual([]);
	});

	it("gets none of the words the last one hadn't sent, which a sign-out forgets", async () => {
		const app = await openedRiver();
		await isWriting(await app.open("river"), "I was going to");
		const { unsentIn } = await import("../outbox/unsent");
		expect(unsentIn("river")).toBe("I was going to");
		await app.signedInAs(null);
		expect(unsentIn("river")).toBe("");
	});
});
