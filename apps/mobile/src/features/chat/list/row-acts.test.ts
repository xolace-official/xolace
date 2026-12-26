/** What someone does with a chat from its row, with and without a connection. */
import { beforeEach, describe, expect, it } from "vitest";
import { type Act, readAct } from "../acts/acts";
import {
	arrives,
	launch,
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

type App = Awaited<ReturnType<typeof launch>>;
type Connect = Awaited<ReturnType<App["inConnect"]>>;

const riverIn = (screen: Connect) => {
	const { state } = screen.result();
	const row =
		state.phase === "ready" && state.rows.find(({ name }) => name === "River");
	if (!row) {
		throw new Error("River isn't in the list");
	}
	return row;
};
const onRiver = async (screen: Connect, act: Act) => {
	screen.result().actions.act(riverIn(screen), act);
	await settle();
	screen.rerender(null);
};
const told = () => phone.markRead.mock.calls.map(([args]) => args);
const READ = {
	clerkUserId: ME,
	conversationId: "river",
	throughItemId: "item-3",
};

beforeEach(async () => {
	const app = await openedRiver();
	arrives("river", "Still there?");
	server.unread = { river: 1 };
	await app.update();
	phone.markRead.mockClear();
});

it("reads it through its last message, which the server hears as when it is opened", async () => {
	const screen = await (await launch(ME)).inConnect();
	expect(riverIn(screen).unread?.count).toBe("1");
	await onRiver(screen, "read");
	expect(told()).toEqual([{ ...READ, queued: false }]);
});

it("reads it offline too: the row shows it, and the server hears later, as read earlier", async () => {
	const app = await launch(ME);
	const screen = await app.inConnect();
	server.online = false;
	screen.rerender(null);
	await onRiver(screen, "read");
	expect(riverIn(screen).unread).toBeUndefined();
	expect(told()).toEqual([]);
	await app.comesBack(screen);
	expect(told()).toEqual([{ ...READ, queued: true }]);
});

it("does what only the server can as the person it was asked by", async () => {
	const screen = await (await launch(ME)).inConnect();
	await onRiver(screen, "eight_hours");
	await onRiver(screen, "unmute");
	screen.result().actions.act(riverIn(screen), "archive");
	await settle();
	const river = { clerkUserId: ME, conversationId: "river" };
	expect(phone.acted).toEqual([
		{ args: { ...river, duration: "eight_hours" }, name: "mute" },
		{ args: { ...river, duration: null }, name: "mute" },
		{ args: { ...river, seenItemId: "item-3" }, name: "archive" },
	]);
});

it.each(["all", "not connected"] as const)(
	"asks nothing of a server that isn't there (%s noticed), then or later",
	async (notices) => {
		const app = await launch(ME);
		const screen = await app.inConnect();
		phone.notices = notices;
		server.online = notices === "not connected";
		screen.rerender(null);
		for (const act of ["archive", "always", "unread"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other, as they would.
			await onRiver(screen, act);
		}
		expect(riverIn(screen)).toMatchObject({ muted: false });
		await app.comesBack(screen);
		expect(phone.acted).toEqual([]);
	}
);

it("does nothing for someone else who has signed in since", async () => {
	const app = await launch(ME);
	const screen = await app.inConnect();
	const { act } = screen.result().actions;
	const river = riverIn(screen);
	await app.signedInAs(SOMEONE_ELSE);
	act(river, "archive");
	act(river, "read");
	await settle();
	expect(phone.acted).toEqual([]);
	expect(told()).toEqual([]);
});

it("shows it unread again at once, though the server is still to hear it was read", async () => {
	const screen = await (await launch(ME)).inConnect();
	server.losesAnswers = true;
	await onRiver(screen, "read");
	expect(riverIn(screen).unread).toBeUndefined();
	await onRiver(screen, "unread");
	expect(riverIn(screen).unread).toBeDefined();
});

it("stays unread by hand when the read before it fails after all", async () => {
	const app = await launch(ME);
	const screen = await app.inConnect();
	const read = Promise.withResolvers<null>();
	phone.markRead.mockImplementationOnce(() => read.promise);
	await onRiver(screen, "read");
	await onRiver(screen, "unread");
	read.reject(new Error("The connection went"));
	await settle();
	screen.rerender(null);
	expect(riverIn(screen).unread).toBeDefined();
	expect(told()).toHaveLength(1);
});

it("leaves one marked unread by hand as it is offline: a read from then wouldn't undo it", async () => {
	server.unread = {};
	server.marked = ["river"];
	const app = await launch(ME);
	const screen = await app.inConnect();
	server.online = false;
	screen.rerender(null);
	await onRiver(screen, readAct(riverIn(screen)));
	expect(riverIn(screen).unread).toBeDefined();
	await app.comesBack(screen);
	await onRiver(screen, readAct(riverIn(screen)));
	expect(told()).toEqual([{ ...READ, queued: false }]);
});

it("archives it from inside too, as far as the phone has it", async () => {
	const thread = await (await launch(ME)).open("river");
	thread.result().actions.act("archive");
	await settle();
	expect(phone.acted).toMatchObject([
		{
			args: { conversationId: "river", seenItemId: "item-3" },
			name: "archive",
		},
	]);
});

describe("this phone's copy of a chat they archive", () => {
	/** From the row, which goes at once. The server is still to answer. */
	async function archiving() {
		const app = await launch(ME);
		const screen = await app.inConnect();
		const answer = Promise.withResolvers<unknown>();
		server.stateAnswer = answer.promise;
		screen.result().actions.act(riverIn(screen), "archive");
		await settle();
		await app.update();
		screen.rerender(null);
		expect(screen.result().state).toMatchObject({ rows: [{ name: "Ash" }] });
		return { answer, app };
	}
	const TEXTS = ["Hi.", "Now is good.", "Still there?"];

	it("stays when the server refuses", async () => {
		const { answer, app } = await archiving();
		answer.reject(new Error("Server Error"));
		await settle();
		await app.update();
		const offline = await offlineAs(ME);
		expect(await namesIn(offline)).toContain("River");
		expect(await textsIn(offline, "river")).toEqual(TEXTS);
	});

	it("stays when the app closes before the server has answered", async () => {
		await archiving();
		server.optimistic = [];
		const offline = await offlineAs(ME);
		expect(await namesIn(offline)).toContain("River");
		expect(await textsIn(offline, "river")).toEqual(TEXTS);
	});

	it("goes once the server has archived it", async () => {
		const { answer, app } = await archiving();
		answer.resolve(null);
		await settle();
		await app.update();
		const offline = await offlineAs(ME);
		expect(await namesIn(offline)).toEqual(["Ash"]);
		expect(await textsIn(offline, "river")).not.toEqual(TEXTS);
	});
});

it("says nothing is archived only once there are no more to load", async () => {
	server.moreArchived = true;
	const screen = await (await launch(ME)).inArchived();
	expect(phone.loadMore).toHaveBeenCalled();
	expect(screen.result().state.phase).toBe("loading");
	server.moreArchived = false;
	screen.rerender(null);
	expect(screen.result().state).toMatchObject({ phase: "ready", rows: [] });
});
