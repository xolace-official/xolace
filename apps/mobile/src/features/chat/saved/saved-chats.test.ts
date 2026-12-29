/**
 * An offline cold start: Clerk can't say who is signed in, and the chats this phone has can still
 * be opened (`dev/phone.ts`).
 */
import { expect, it } from "vitest";
import {
	arrives,
	launch,
	leftBehind,
	ME,
	offlineAs,
	openedRiver,
	pass,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
} from "../dev/phone";

const DAY_MS = 24 * 60 * 60_000;

/** They had River's chat open, and the app starts where nothing can be reached. */
async function startsOffline() {
	await openedRiver();
	const app = await offlineAs();
	return { app, message: await app.cantReach() };
}

type Screen = Awaited<
	ReturnType<Awaited<ReturnType<typeof startsOffline>>["message"]["open"]>
>;
const textsOf = (screen: Screen) => {
	const { state } = screen.result();
	return state.phase === "ready"
		? state.rows.flatMap((row) => (row.kind === "message" ? [row.text] : []))
		: state.phase;
};

it("offers the last person's chats, as this phone has them", async () => {
	const { message } = await startsOffline();
	expect(message.offers()).toBe(true);
	const list = (await message.openList()).result().state;
	expect(list.connecting).toBe(true);
	expect(list.phase === "ready" && list.rows.map(({ name }) => name)).toEqual([
		"River",
		"Ash",
	]);
	expect(textsOf(await message.open("river"))).toEqual(["Hi.", "Now is good."]);
});

it("offers nothing where nobody has had a chat", async () => {
	const app = await offlineAs();
	expect((await app.cantReach()).offers()).toBe(false);
});

it("offers nothing once they have signed out", async () => {
	const app = await openedRiver();
	await app.signedInAs(null);
	const next = await offlineAs();
	expect((await next.cantReach()).offers()).toBe(false);
});

it("offers nothing once they have logged out, though Clerk's server never heard of it", async () => {
	const app = await openedRiver();
	await app.signsOut(() => Promise.reject(new Error("Network request failed")));
	expect((await app.cantReach()).offers()).toBe(false);
	expect(leftBehind()).toEqual([]);
	const next = await offlineAs();
	expect((await next.cantReach()).offers()).toBe(false);
});

it("offers nothing when the app closed in the middle of a sign-out", async () => {
	await openedRiver();
	// The database is busy, so it can't be closed and deleted yet.
	phone.opening = [];
	const app = await launch(ME);
	await app.signedInAs(null);
	phone.opening = null;
	const next = await offlineAs();
	expect((await next.cantReach()).offers()).toBe(false);
});

it("opens for a link only once the message has found whose chats they are", async () => {
	await openedRiver();
	const app = await offlineAs();
	expect(await app.linksOpen()).toBe(false);
	await app.cantReach();
	expect(await app.linksOpen()).toBe(true);
	await app.signedInAs(null);
	expect(await app.linksOpen()).toBe(false);
});

it("goes by Clerk, when it says who it is while the phone still looks for whose they are", async () => {
	await openedRiver();
	const app = await offlineAs();
	phone.keyWaits = [];
	const message = await app.cantReach();
	await app.signedInAs(null);
	for (const give of phone.keyWaits) {
		give();
	}
	await settle();
	expect(message.offers()).toBe(false);
	expect(await app.linksOpen()).toBe(false);
});

it("offers nothing until the phone gives out the key", async () => {
	await openedRiver();
	phone.secureLocked = true;
	const app = await offlineAs();
	expect((await app.cantReach()).offers()).toBe(false);
});

it("sends what they wrote only once they are signed in again", async () => {
	const { app, message } = await startsOffline();
	const thread = await message.open("river");
	thread.result().actions.send("Are you there?");
	await settle();
	expect(textsOf(thread)).toContain("Are you there?");

	// Xolace can be reached, but nobody has said yet who this is.
	await app.comesBack(thread);
	expect(server.given).toEqual([]);

	await app.signedInAs(ME);
	await app.reopened();
	expect(server.given).toMatchObject([
		{ clerkUserId: ME, text: "Are you there?" },
	]);
});

it("deletes it all, unsent, when someone else turns out to be signed in", async () => {
	const { app, message } = await startsOffline();
	const thread = await message.open("river");
	thread.result().actions.send("For River only.");
	await settle();

	await app.comesBack(thread);
	await app.signedInAs(SOMEONE_ELSE);
	thread.rerender(null);
	expect(textsOf(thread)).toBe("loading");
	expect(message.offers()).toBe(false);
	await app.reopened();
	expect(server.given).toEqual([]);
	expect(phone.routes).toEqual([]);
});

it("asks the server for nothing, even as it comes back", async () => {
	const { app, message } = await startsOffline();
	const thread = await message.open("river");
	arrives("river", "Newer, for whoever is signed in.");
	// Nothing they could ask has an answer without a session. This one would show.
	server.live = false;
	await app.comesBack(thread);
	expect(textsOf(thread)).toEqual(["Hi.", "Now is good."]);
});

it("asks the server for nothing from the list either", async () => {
	const { app, message } = await startsOffline();
	const list = await message.openList();
	server.live = false;
	await app.comesBack(list);
	expect(list.result().state).toMatchObject({
		phase: "ready",
		rows: [{ name: "River" }, { name: "Ash" }],
	});
});

it("tells what they read there as read earlier, even once Xolace is back", async () => {
	await openedRiver();
	const before = await launch(ME);
	arrives("river", "Still there?");
	server.unread = { river: 1 };
	await before.update();
	await settle();
	phone.markRead.mockClear();

	const app = await offlineAs();
	const message = await app.cantReach();
	await app.comesBack();
	await message.open("river");
	await settle();
	expect(phone.markRead).not.toHaveBeenCalled();

	await app.signedInAs(ME);
	await app.reopened();
	expect(phone.markRead.mock.calls.at(0)).toMatchObject([
		{ conversationId: "river", queued: true },
	]);
});

it("asks before it sends one that has waited a day", async () => {
	const { app, message } = await startsOffline();
	const thread = await message.open("river");
	thread.result().actions.send("Tonight?");
	await settle();
	await pass(DAY_MS);
	const { state } = thread.result();
	const last = state.phase === "ready" ? state.rows.at(-1) : undefined;
	expect(last).toMatchObject({
		notSent: "tap to send",
		text: "Tonight?",
	});

	await app.comesBack(thread);
	await app.signedInAs(ME);
	await app.reopened();
	expect(server.given).toEqual([]);
});

it("goes back to the chat they were in once they are signed in", async () => {
	const { app, message } = await startsOffline();
	await message.open("river");
	await app.signedInAs(ME);
	await app.reopened();
	expect(phone.routes).toEqual([
		{
			params: { conversationId: "river", reopened: "1" },
			pathname: "/chat/[conversationId]",
		},
	]);
	// Only the once.
	await app.reopened();
	expect(phone.routes).toEqual([]);
});

it("leaves them where a link took them instead", async () => {
	const { app, message } = await startsOffline();
	await message.open("river");
	await app.signedInAs(ME);
	await app.reopened("/kits/calm");
	expect(phone.routes).toEqual([]);
	await app.reopened();
	expect(phone.routes).toEqual([]);
});

it("goes back to the list if that was open", async () => {
	const { app, message } = await startsOffline();
	await message.openList();
	await app.signedInAs(ME);
	await app.reopened();
	expect(phone.routes).toEqual(["/connect"]);
});

it("goes nowhere by itself if they had left their chats", async () => {
	const { app, message } = await startsOffline();
	(await message.open("river")).unmount();
	await app.cantReach();
	await app.signedInAs(ME);
	await app.reopened();
	expect(phone.routes).toEqual([]);
});

it("changes nothing for someone Clerk knows", async () => {
	await openedRiver();
	const app = await launch(ME);
	expect((await app.cantReach()).offers()).toBe(true);
});
