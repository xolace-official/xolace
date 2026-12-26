/** How far someone has read, when the server can't be told at once. */
import { ConvexError } from "convex/values";
import { beforeEach, expect, it } from "vitest";
import {
	arrives,
	launch,
	ME,
	offlineAs,
	openedRiver,
	pass,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
	textsIn,
} from "../dev/phone";

type App = Awaited<ReturnType<typeof launch>>;

const told = () => phone.markRead.mock.calls.map(([args]) => args);
const unreadIn = async (app: App, name: string) => {
	const state = await app.connect();
	const rows = state.phase === "ready" ? state.rows : [];
	return rows.find((row) => row.name === name)?.unread?.count;
};
const QUEUED = {
	clerkUserId: ME,
	conversationId: "river",
	queued: true,
	throughItemId: "item-3",
};

/** River wrote while the app was open elsewhere, and then the connection went. */
beforeEach(async () => {
	const app = await openedRiver();
	arrives("river", "Still there?");
	server.unread = { river: 1 };
	await app.update();
	await settle();
	phone.markRead.mockClear();
});

it("is told at once while Xolace can be reached, as read now", async () => {
	await textsIn(await launch(ME), "river");
	expect(told()).toEqual([{ ...QUEUED, queued: false }]);
});

it("counts as read earlier before the app says it is offline, too", async () => {
	const app = await launch(ME);
	phone.notices = "not connected";
	const thread = await app.open("river");
	expect(phone.markRead).not.toHaveBeenCalled();
	// They leave the chat before the connection is back.
	thread.unmount();
	await app.comesBack();
	expect(told()).toEqual([QUEUED]);
});

it("tries again when the server fails without a reason", async () => {
	phone.markRead.mockRejectedValueOnce(new Error("Server Error"));
	await textsIn(await launch(ME), "river");
	expect(told()).toHaveLength(1);
	await pass(30_000);
	expect(told()).toEqual([{ ...QUEUED, queued: false }, QUEUED]);
});

it("waits offline, through a restart, and is told as read earlier", async () => {
	const offline = await offlineAs(ME);
	expect(await unreadIn(offline, "River")).toBe("1");
	await textsIn(offline, "river");
	expect(await unreadIn(offline, "River")).toBeUndefined();
	expect(told()).toEqual([]);

	const app = await launch(ME);
	expect(await unreadIn(app, "River")).toBeUndefined();
	await app.comesBack();
	expect(told()).toEqual([QUEUED]);
	await app.update();
	expect(told()).toHaveLength(1);
});

/** The server's answers to these reads, in order, for the test to give. */
function answersByHand() {
	const answers: Array<{ fail: () => void; take: () => void }> = [];
	phone.markRead.mockImplementation(
		() =>
			new Promise<null>((resolve, reject) => {
				answers.push({
					fail: () => reject(new Error("Server Error")),
					take: () => resolve(null),
				});
			})
	);
	return answers;
}
const FURTHER = { ...QUEUED, throughItemId: "item-4" };

/** Reads up to "Still there?", and then the next one, before the server answers. */
async function readsOn(app: App) {
	const thread = await app.open("river");
	arrives("river", "Hello?");
	return async () => {
		thread.rerender(null);
		await settle();
	};
}

it("keeps the furthest, when the one before it fails late", async () => {
	const answers = answersByHand();
	const next = await readsOn(await launch(ME));
	await next();
	expect(told()).toHaveLength(2);
	answers[0]?.fail();
	await settle();
	// The app closes before the server has answered the second.
	await launch(ME);
	expect(told().slice(2)).toEqual([FURTHER]);
});

it("keeps one read since, when the server takes the one before it", async () => {
	const answers = answersByHand();
	const app = await launch(ME);
	const next = await readsOn(app);
	phone.notices = "not connected";
	await next();
	answers[0]?.take();
	await settle();
	await app.comesBack();
	expect(told()).toEqual([{ ...QUEUED, queued: false }, FURTHER]);
});

it("counts as read earlier when the app closed before the server answered", async () => {
	answersByHand();
	await textsIn(await launch(ME), "river");
	await launch(ME);
	expect(told()).toEqual([{ ...QUEUED, queued: false }, QUEUED]);
});

it("leaves a message that came since unread", async () => {
	await textsIn(await offlineAs(ME), "river");
	arrives("river", "Hello?");
	server.unread = { river: 2 };
	const app = await launch(ME);
	await app.comesBack();
	expect(await unreadIn(app, "River")).toBe("2");
});

it("waits for chat to be on again, but not for a chat that is gone", async () => {
	const app = await offlineAs(ME);
	await textsIn(app, "river");
	const refuse = (code: string) =>
		phone.markRead.mockRejectedValueOnce(new ConvexError({ code }));
	refuse("not_live");
	await app.comesBack();
	refuse("chat_not_found");
	await pass(30_000);
	await pass(30_000);
	expect(told()).toEqual([QUEUED, QUEUED]);
});

it("goes with its person", async () => {
	const app = await offlineAs(ME);
	await textsIn(app, "river");
	await app.signedInAs(SOMEONE_ELSE);
	await app.comesBack();
	await app.reopened();
	expect(told()).toEqual([]);
});
