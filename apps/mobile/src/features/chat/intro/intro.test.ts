/** The one-time intro before the list: when it shows, and what goes on from it. */
import { beforeEach, describe, expect, it } from "vitest";
import {
	launch,
	ME,
	namesIn,
	offlineAs,
	pass,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
} from "../dev/phone";

type App = Awaited<ReturnType<typeof launch>>;
type Connect = Awaited<ReturnType<App["inConnect"]>>;

const phaseOf = (screen: Connect) => screen.result().state.phase;
const goOn = async (screen: Connect) => {
	screen.result().actions.continueIntro();
	await settle();
	screen.rerender(null);
};
const TOLD = { args: { clerkUserId: ME }, name: "introSeen" };

beforeEach(() => {
	server.intro = { hadOldChats: true, seen: false };
});

it("comes before the list once, and the server and PostHog each hear of it once", async () => {
	const app = await launch(ME);
	const screen = await app.inConnect();
	expect(screen.result().state).toMatchObject({
		hadOldChats: true,
		phase: "intro",
	});
	const { continueIntro } = screen.result().actions;
	continueIntro();
	continueIntro();
	await settle();
	screen.rerender(null);
	expect(phaseOf(screen)).toBe("ready");
	await app.comesBack(screen);
	expect(phone.acted).toEqual([TOLD]);
	expect(phone.capture.mock.calls).toEqual([["chat_intro_continued", {}]]);
	expect(await (await launch(ME)).connect()).toMatchObject({ phase: "ready" });
});

it("doesn't show on a second phone", async () => {
	server.intro = { hadOldChats: true, seen: true };
	expect(await (await launch(ME)).connect()).toMatchObject({ phase: "ready" });
	expect(phone.acted).toEqual([]);
	expect(phone.capture).not.toHaveBeenCalled();
});

it("shows the holding screen first while chat is off", async () => {
	server.live = false;
	const screen = await (await launch(ME)).inConnect();
	expect(phaseOf(screen)).toBe("holding");
	server.live = true;
	screen.rerender(null);
	expect(phaseOf(screen)).toBe("intro");
});

describe("where the server can't be asked", () => {
	/** An earlier run kept the chats, from another screen: they haven't been to Connect. */
	const keptBefore = async () => {
		await launch(ME);
	};

	it("holds the list back while an answer may still come, then lets them in", async () => {
		await keptBefore();
		phone.notices = "nothing";
		const screen = await (await offlineAs(ME)).inConnect();
		expect(phaseOf(screen)).toBe("loading");
		phone.notices = "all";
		screen.rerender(null);
		expect(phaseOf(screen)).toBe("ready");
	});

	it("leaves the list they were let in to when the connection is back, and comes the next time", async () => {
		await keptBefore();
		const app = await offlineAs(ME);
		const screen = await app.inConnect();
		expect(phaseOf(screen)).toBe("ready");
		await app.comesBack(screen);
		expect(phaseOf(screen)).toBe("ready");
		expect(await (await launch(ME)).connect()).toMatchObject({
			phase: "intro",
		});
	});

	/** The connection is dead, and the phone hasn't noticed: nothing comes, and nothing says so. */
	const unnoticed = async () => {
		phone.notices = "nothing";
		const app = await offlineAs(ME);
		return { app, screen: await app.inConnect() };
	};

	it("lets them in to their chats after a few seconds without an answer, and a late one leaves the list", async () => {
		await keptBefore();
		const { app, screen } = await unnoticed();
		await pass(3900);
		expect(phaseOf(screen)).toBe("loading");
		await pass(200);
		expect(phaseOf(screen)).toBe("ready");
		await app.comesBack(screen);
		expect(phaseOf(screen)).toBe("ready");
		expect(await (await launch(ME)).connect()).toMatchObject({
			phase: "intro",
		});
	});

	it("comes with a late answer where there was no list to let them in to", async () => {
		const { app, screen } = await unnoticed();
		await pass(10_000);
		expect(phaseOf(screen)).toBe("loading");
		await app.comesBack(screen);
		expect(phaseOf(screen)).toBe("intro");
	});

	it("comes before chats that only just arrived, however long those took", async () => {
		server.introLate = true;
		const { app, screen } = await unnoticed();
		await pass(10_000);
		await app.comesBack(screen);
		await pass(1000);
		expect(phaseOf(screen)).toBe("loading");
		server.introLate = false;
		screen.rerender(null);
		expect(phaseOf(screen)).toBe("intro");
	});

	it("lets them in to chats that arrived, when its own answer fails late or never comes", async () => {
		server.introLate = true;
		const app = await launch(ME);
		const [fails, never] = [await app.inConnect(), await app.inConnect()];
		await pass(1000);
		expect(phaseOf(fails)).toBe("loading");
		server.introFails = true;
		fails.rerender(null);
		expect(phaseOf(fails)).toBe("ready");
		server.introFails = false;
		expect(phaseOf(never)).toBe("loading");
		await pass(3100);
		expect(phaseOf(never)).toBe("ready");
	});

	it("still comes first when there was no list to let them in to", async () => {
		const app = await offlineAs(ME);
		const screen = await app.inConnect();
		expect(phaseOf(screen)).toBe("loading");
		await app.comesBack(screen);
		expect(phaseOf(screen)).toBe("intro");
	});

	it("lets them in to their chats when the server fails on it", async () => {
		server.introFails = true;
		expect(await (await launch(ME)).connect()).toMatchObject({
			phase: "ready",
		});
		expect(phone.acted).toEqual([]);
	});

	it("shows the saved chats at once to someone this phone knows has seen it", async () => {
		server.intro = { hadOldChats: true, seen: true };
		await (await launch(ME)).connect();
		phone.notices = "nothing";
		expect(await namesIn(await offlineAs(ME))).toContain("River");
	});

	it("never stands before the chats saved on this phone, signed out", async () => {
		await keptBefore();
		const list = await (await (await offlineAs()).cantReach()).openList();
		expect(phaseOf(list)).toBe("ready");
	});
});

describe("Continue that the server doesn't hear", () => {
	it("holds offline and after a restart, and goes once there is a connection", async () => {
		const screen = await (await launch(ME)).inConnect();
		server.online = false;
		screen.rerender(null);
		await goOn(screen);
		expect(phaseOf(screen)).toBe("ready");
		expect(phone.acted).toEqual([]);

		const app = await offlineAs(ME);
		const again = await app.inConnect();
		expect(phaseOf(again)).toBe("ready");
		await app.comesBack(again);
		expect(phaseOf(again)).toBe("ready");
		expect(phone.acted).toEqual([TOLD]);
		expect(phone.capture).toHaveBeenCalledTimes(1);
	});

	it("goes again on their next visit when it failed, and doesn't ask them again", async () => {
		server.losesAnswers = true;
		const screen = await (await launch(ME)).inConnect();
		await goOn(screen);
		expect(phaseOf(screen)).toBe("ready");
		server.losesAnswers = false;
		expect(await (await launch(ME)).connect()).toMatchObject({
			phase: "ready",
		});
		expect(phone.acted).toEqual([TOLD, TOLD]);
		expect(server.intro.seen).toBe(true);
	});

	it("isn't asked of them again after chat was switched off and on", async () => {
		server.losesAnswers = true;
		const app = await launch(ME);
		const screen = await app.inConnect();
		await goOn(screen);
		server.live = false;
		await app.update();
		screen.rerender(null);
		expect(phaseOf(screen)).toBe("holding");
		server.live = true;
		await app.update();
		screen.rerender(null);
		expect(phaseOf(screen)).toBe("ready");
	});
});

it("lets go of whoever presses Continue once the chats are someone else's, and records nothing", async () => {
	const app = await launch(ME);
	const screen = await app.inConnect();
	await app.signedInAs(SOMEONE_ELSE);
	await goOn(screen);
	expect(phaseOf(screen)).not.toBe("intro");
	expect(phone.acted).toEqual([]);
	expect(phone.capture).not.toHaveBeenCalled();
	expect(await app.connect()).toMatchObject({ phase: "intro" });
});

it("asks the next person on the phone, and takes nothing for them from the last one", async () => {
	const app = await launch(ME);
	const screen = await app.inConnect();
	const { continueIntro } = screen.result().actions;
	await app.signedInAs(SOMEONE_ELSE);
	continueIntro();
	await settle();
	expect(phone.acted).toEqual([]);
	expect(phone.capture).not.toHaveBeenCalled();
	expect(await app.connect()).toMatchObject({ phase: "intro" });
});

it("opened again, is the same page, and marks nothing", async () => {
	server.intro = { hadOldChats: true, seen: true };
	const page = (await (await launch(ME)).inWhatsNew()).result();
	expect(page?.hadOldChats).toBe(true);
	page?.onContinue();
	await settle();
	expect(phone.acted).toEqual([]);
	expect(phone.capture).not.toHaveBeenCalled();
});

it("goes on to the list when a link opened the page with nothing beneath it", async () => {
	phone.startedHere = true;
	(await (await launch(ME)).inWhatsNew()).result()?.onContinue();
	expect(phone.went).toEqual(["/connect"]);
});

it("isn't there to open while chat is off", async () => {
	server.live = false;
	const page = await (await launch(ME)).inWhatsNew();
	expect(page.result()).toBeUndefined();
	server.live = true;
	page.rerender(null);
	expect(page.result()).toMatchObject({ hadOldChats: true });
});
