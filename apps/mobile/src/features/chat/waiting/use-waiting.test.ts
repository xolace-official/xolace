/** The strip over the chats, and the sheet a request in it opens. */
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FROM_ME, NOW } from "../dev/fixtures";
import { chat, launch, ME, phone, server, settle } from "../dev/phone";

const [DECLINED, EXPIRED] = FROM_ME.answered;
const [AMARA, ASH] = FROM_ME.outgoing;
const told = (name: string) => phone.acted.filter((one) => one.name === name);

type App = Awaited<ReturnType<typeof launch>>;
type List = Awaited<ReturnType<App["inConnect"]>>;
type Sheet = Awaited<ReturnType<App["openWaiting"]>>;

/** Connect, with its strip on the screen. */
async function openList(app?: App): Promise<List> {
	const list = await (app ?? (await launch(ME))).inConnect();
	act(() => list.result().actions.showStrip(true));
	return list;
}
const titles = (list: List) =>
	list.result().state.strip.map(({ title }) => title);
const covers = (screen: List | Sheet, covered: boolean) => {
	phone.covered = covered;
	screen.rerender(null);
};

beforeEach(() => {
	phone.minute = NOW.getTime();
	server.fromMe = { answered: [], outgoing: [AMARA] };
});

describe("the strip", () => {
	it("shows a request that waits, and its answer in its place", async () => {
		const list = await openList();
		expect(titles(list)).toEqual(["Waiting on Amara"]);
		server.fromMe = {
			answered: [{ ...DECLINED, name: "Amara", requestId: AMARA.requestId }],
			outgoing: [],
		};
		list.rerender(null);
		expect(titles(list)).toEqual(["Amara couldn't take this one on"]);
	});

	it("says one ran out within the minute, swept or not", async () => {
		server.fromMe = { answered: [], outgoing: [ASH] };
		const list = await openList();
		expect(list.result().state.strip[0]?.line).toBe(
			"12 min left to answer · we'll let you know"
		);
		vi.setSystemTime(ASH.requestExpiresAt);
		phone.minute = ASH.requestExpiresAt;
		list.rerender(null);
		expect(titles(list)).toEqual(["Your request to Ash ran out"]);
	});

	it("counts by the server's clock", async () => {
		server.clockAhead = 6 * 3_600_000;
		const list = await openList();
		expect(list.result().state.strip[0]?.line).toBe(
			"41h left to answer · we'll let you know"
		);
	});

	it("keeps what waits while Xolace can't be reached, and says nothing it can't know", async () => {
		server.fromMe = { answered: [], outgoing: [ASH] };
		const list = await openList();
		server.online = false;
		phone.minute = ASH.requestExpiresAt + 1;
		list.rerender(null);
		expect(list.result().state.strip[0]).toMatchObject({
			line: "Needs a connection",
			title: "Waiting on Ash",
		});
	});

	it("is empty while chat is off", async () => {
		server.live = false;
		expect((await openList()).result().state.strip).toEqual([]);
	});
});

describe("the day an answer stays", () => {
	const SHOWN = [
		{
			args: { clerkUserId: ME, requestIds: [DECLINED.requestId] },
			name: "answersShown",
		},
	];
	beforeEach(() => {
		server.fromMe = { answered: [DECLINED], outgoing: [] };
	});

	it("starts once it is in front of them, and only once", async () => {
		const list = await openList();
		await settle();
		list.rerender(null);
		list.rerender(null);
		expect(told("answersShown")).toEqual(SHOWN);
		expect(titles(list)).toHaveLength(1);
	});

	it("doesn't start under another screen, nor scrolled out of sight", async () => {
		phone.covered = true;
		const list = await openList();
		expect(told("answersShown")).toEqual([]);
		act(() => list.result().actions.showStrip(false));
		covers(list, false);
		expect(told("answersShown")).toEqual([]);
		act(() => list.result().actions.showStrip(true));
		expect(told("answersShown")).toEqual(SHOWN);
	});

	it("isn't told again for one it started for on an earlier visit", async () => {
		server.fromMe = {
			answered: [{ ...DECLINED, shown: true }],
			outgoing: [],
		};
		await openList();
		expect(told("answersShown")).toEqual([]);
	});

	it("doesn't start while the phone isn't connected, for Convex would say it later", async () => {
		const list = await openList();
		phone.acted = [];
		server.fromMe = { answered: [EXPIRED], outgoing: [] };
		phone.notices = "not connected";
		list.rerender(null);
		expect(told("answersShown")).toEqual([]);
		phone.notices = "all";
		list.rerender(null);
		expect(told("answersShown")).toHaveLength(1);
	});
});

describe("what a screen reader hears over the chats", () => {
	const accepts = () => {
		server.fromMe = { answered: [], outgoing: [] };
		server.chats = { ...server.chats, amara: chat("amara", "Amara") };
	};
	it("is that they accepted, in the answer that brings the chat", async () => {
		const list = await openList();
		accepts();
		list.rerender(null);
		const { state } = list.result();
		expect(state.strip).toEqual([]);
		expect(
			state.phase === "ready" && state.rows.map(({ name }) => name)
		).toContain("Amara");
		expect(phone.announce.mock.calls).toEqual([
			["Amara accepted. Your chat is in the list.", { queue: true }],
		]);
	});

	it("waits until nothing covers the chats, Help above all, and is said once", async () => {
		const list = await openList();
		covers(list, true);
		accepts();
		list.rerender(null);
		expect(phone.announce).not.toHaveBeenCalled();
		covers(list, false);
		covers(list, true);
		covers(list, false);
		expect(phone.announce).toHaveBeenCalledOnce();
	});

	it("is nothing of what was there as they came", async () => {
		server.fromMe = FROM_ME;
		await openList();
		expect(phone.announce).not.toHaveBeenCalled();
	});
});

describe("a request's sheet", () => {
	const open = async (id: string) => (await launch(ME)).openWaiting(id);
	const says = (sheet: Sheet) => {
		const { state } = sheet.result();
		return state.phase === "ready" ? state.says.title : state.phase;
	};

	it("says what happens next, and leaves an answer they haven't had alone", async () => {
		const sheet = await open(AMARA.requestId);
		expect(says(sheet)).toBe("Amara has your request");
		act(() => sheet.result().actions.close());
		expect(phone.went).toEqual(["back"]);
		sheet.unmount();
		expect(told("answerSeen")).toEqual([]);
	});

	it("takes an answer out of the strip as it goes, however it goes", async () => {
		server.fromMe = { answered: [DECLINED], outgoing: [] };
		const sheet = await open(DECLINED.requestId);
		expect(told("answerSeen")).toEqual([]);
		sheet.unmount();
		expect(told("answerSeen")).toEqual([
			{
				args: { clerkUserId: ME, requestId: DECLINED.requestId },
				name: "answerSeen",
			},
		]);
	});

	it("keeps an answer in the strip that it couldn't tell the server of", async () => {
		server.fromMe = { answered: [DECLINED], outgoing: [] };
		const sheet = await open(DECLINED.requestId);
		phone.notices = "not connected";
		sheet.rerender(null);
		sheet.unmount();
		expect(told("answerSeen")).toEqual([]);
	});

	it("keeps what they are reading when their other phone has seen it", async () => {
		server.fromMe = { answered: [DECLINED], outgoing: [] };
		const sheet = await open(DECLINED.requestId);
		server.fromMe = { answered: [], outgoing: [] };
		sheet.rerender(null);
		expect(says(sheet)).toBe("Theo couldn't take this one on");
		expect(phone.went).toEqual([]);
	});

	it("turns into the answer as they read, and says so once", async () => {
		const sheet = await open(AMARA.requestId);
		server.fromMe = {
			answered: [{ ...EXPIRED, name: "Amara", requestId: AMARA.requestId }],
			outgoing: [],
		};
		covers(sheet, true);
		expect(phone.announce).not.toHaveBeenCalled();
		covers(sheet, false);
		sheet.rerender(null);
		expect(says(sheet)).toBe("Your request to Amara ran out");
		expect(phone.announce.mock.calls).toEqual([
			["Your request to Amara ran out", { queue: true }],
		]);
	});

	it("is what says so, and the chats beneath don't say it again", async () => {
		const app = await launch(ME);
		const list = await openList(app);
		covers(list, true);
		phone.covered = false;
		const sheet = await app.openWaiting(AMARA.requestId);
		phone.covered = true;
		const answer = { ...EXPIRED, name: "Amara", requestId: AMARA.requestId };
		server.fromMe = { answered: [answer], outgoing: [] };
		list.rerender(null);
		covers(sheet, false);
		expect(phone.announce).toHaveBeenCalledOnce();
		// It goes before the server has heard that they saw it, so the strip still has the answer.
		phone.notices = "not connected";
		sheet.rerender(null);
		sheet.unmount();
		expect(titles(list)).toEqual(["Your request to Amara ran out"]);
		covers(list, false);
		expect(phone.announce).toHaveBeenCalledOnce();

		// Asked again, it is the same request, and its next answer is news.
		server.fromMe = { answered: [], outgoing: [AMARA] };
		list.rerender(null);
		server.fromMe = { answered: [answer], outgoing: [] };
		list.rerender(null);
		expect(phone.announce).toHaveBeenCalledTimes(2);
	});

	it("closes once they accept, for the chat is in the list", async () => {
		const sheet = await open(AMARA.requestId);
		server.fromMe = { answered: [], outgoing: [] };
		sheet.rerender(null);
		expect(phone.went).toEqual(["back"]);
	});

	it("closes on what isn't theirs, onto the chats where a link opened it", async () => {
		phone.startedHere = true;
		const sheet = await open("someone-elses");
		expect(phone.went).toEqual(["/connect"]);
		expect(sheet.result().state.phase).toBe("loading");
	});

	it("waits for the server before it closes on anything", async () => {
		server.online = false;
		const sheet = await open(AMARA.requestId);
		expect(sheet.result().state.phase).toBe("loading");
		expect(phone.went).toEqual([]);
	});

	it("waits for it too when an older answer, from before this request, is all there is", async () => {
		const app = await launch(ME);
		await openList(app);
		server.fromMe = { answered: [], outgoing: [AMARA, ASH] };
		server.online = false;
		server.statusHeld = true;
		phone.minute += 60_000;
		vi.setSystemTime(Date.now() + 60_000);
		const sheet = await app.openWaiting(ASH.requestId);
		expect(says(sheet)).toBe("loading");
		expect(phone.went).toEqual([]);
		await app.comesBack(sheet);
		expect(says(sheet)).toBe("Ash has your request");
	});

	it("says what the strip does when it opens once Xolace can't be reached", async () => {
		const app = await launch(ME);
		await openList(app);
		server.online = false;
		server.statusHeld = true;
		phone.minute += 60_000;
		const sheet = await app.openWaiting(AMARA.requestId);
		expect(says(sheet)).toBe("Amara has your request");
	});

	it("goes on to where they chose once it has gone, on one tap or two", async () => {
		const sheet = await open(AMARA.requestId);
		act(() => {
			sheet.result().actions.findOthers();
			phone.covered = true;
			sheet.result().actions.findOthers();
		});
		expect(phone.went).toEqual(["back"]);
		sheet.unmount();
		expect(phone.went).toEqual(["back", "/xolacers"]);
	});

	it("goes nowhere for an account that signed out meanwhile", async () => {
		const app = await launch(ME);
		const sheet = await app.openWaiting(AMARA.requestId);
		act(() => sheet.result().actions.findOthers());
		await app.signedInAs(null);
		phone.went = [];
		sheet.unmount();
		expect(phone.went).toEqual([]);
	});

	it("goes on to the page of one who didn't answer", async () => {
		server.fromMe = { answered: [EXPIRED], outgoing: [] };
		const sheet = await open(EXPIRED.requestId);
		act(() => sheet.result().actions.seePage());
		sheet.unmount();
		expect(phone.went).toEqual(["back", "/xolacers/[profileId]"]);
	});
});
