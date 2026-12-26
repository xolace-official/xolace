/** What someone does with a chat from its row, with and without a connection. */
import { beforeEach, expect, it } from "vitest";
import { type Act, readAct } from "../acts/acts";
import {
	arrives,
	launch,
	ME,
	openedRiver,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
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
	await onRiver(screen, "archive");
	await onRiver(screen, "eight_hours");
	await onRiver(screen, "unmute");
	const river = { clerkUserId: ME, conversationId: "river" };
	expect(phone.acted).toEqual([
		{ args: river, name: "archive" },
		{ args: { ...river, duration: "eight_hours" }, name: "mute" },
		{ args: { ...river, duration: null }, name: "mute" },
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
