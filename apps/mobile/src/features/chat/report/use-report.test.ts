/** The report sheet: what goes to the server, what they are told, and where it leaves them. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { ASH, REQUESTS } from "../dev/fixtures";
import {
	type Chat,
	launch,
	ME,
	phone,
	ROUTE,
	SOMEONE_ELSE,
	server,
	settle,
} from "../dev/phone";
import type { ReportRoute } from "../paths";

const PAGE_SEEN = /^Xolace's team will see this page as it is now\./;
const UNTOLD = /^[\w ]+ isn't told that you reported them\.$/;
const [ASKER] = REQUESTS;
const MESSAGE = { conversationId: "river", itemId: "2" };
const PERSON = { conversationId: "river" };
const REQUEST = { requestId: ASKER.requestId };
const PAGE = { xolacerProfileId: "ash" };

const openOn = async (about: ReportRoute) =>
	(await launch(ME)).openReport(about);
type Sheet = Awaited<ReturnType<typeof openOn>>;

const now = (sheet: Sheet) => {
	const { state } = sheet.result();
	if (state.phase !== "asking") {
		throw new Error(`the sheet is ${state.phase}`);
	}
	return state;
};
type Reason = Parameters<ReturnType<Sheet["result"]>["actions"]["choose"]>[0];
const say = async (sheet: Sheet, reason: Reason, text?: string) => {
	await act(() => {
		sheet.result().actions.choose(reason);
		if (text !== undefined) {
			sheet.result().actions.write(text);
		}
	});
};
const alsoBlock = (sheet: Sheet) =>
	act(() => sheet.result().actions.block(true));
const send = async (sheet: Sheet) => {
	await act(() => sheet.result().actions.send());
	await settle();
	sheet.rerender(null);
};
const close = (sheet: Sheet) => act(() => sheet.result().actions.close());
const refuse = (code: string) => {
	server.refuseReport = () => {
		throw new ConvexError({ code, message: "No." });
	};
};
const riverIs = (fields: Partial<Chat["thread"]>) => {
	const river = server.chats.river as Chat;
	server.chats.river = { ...river, thread: { ...river.thread, ...fields } };
};

beforeEach(() => {
	phone.minute = ASKER.requestExpiresAt - 60_000;
	server.requests = [...REQUESTS];
});

describe("what it is about", () => {
	it.each<[string, ReportRoute, string, object]>([
		["a message", MESSAGE, "reportItem", MESSAGE],
		["someone in a chat", PERSON, "reportPerson", PERSON],
		["who sent a request", REQUEST, "reportAsker", REQUEST],
		["a Xolacer, from their page", PAGE, "reportXolacer", PAGE],
	])("reports %s", async (_, about, name, args) => {
		const sheet = await openOn(about);
		await say(sheet, "harassment");
		await send(sheet);
		expect(server.reports).toEqual([
			{
				args: {
					...args,
					alsoBlock: false,
					clerkUserId: ME,
					clientId: expect.any(String),
					otherText: undefined,
					reason: "harassment",
				},
				name,
			},
		]);
		expect(sheet.result().state).toEqual({
			body: "A person at Xolace will look into it.",
			phase: "sent",
		});
	});

	it("offers a seeker what only a Xolacer can do, and nobody else", async () => {
		const reasons = (sheet: Sheet) => now(sheet).reasons.map(({ id }) => id);
		riverIs({ role: "seeker" });
		expect(reasons(await openOn(PERSON))).toContain("outside_role");
		expect(reasons(await openOn(PAGE))).toContain("outside_role");
		riverIs({ role: "xolacer" });
		expect(reasons(await openOn(PERSON))).not.toContain("outside_role");
		expect(reasons(await openOn(REQUEST))).not.toContain("outside_role");
	});

	it("says what staff will see, and nothing of messages where there are none", async () => {
		expect(now(await openOn(MESSAGE))).toMatchObject({
			line: "Xolace's team will see this message and some of the messages around it. River isn't told that you reported them.",
			title: "Why are you reporting this message?",
		});
		expect(now(await openOn(PERSON))).toMatchObject({
			line: "Xolace's team will see the latest messages here. River isn't told that you reported them.",
			title: "Why are you reporting River?",
		});
		expect(now(await openOn(PAGE)).line).toMatch(PAGE_SEEN);
		expect(now(await openOn(REQUEST)).line).toMatch(UNTOLD);
		(server.chats.river as Chat).items = [];
		expect(now(await openOn(PERSON)).line).toMatch(UNTOLD);
	});
});

describe("before it can go", () => {
	it("needs a reason, and their own words for something else", async () => {
		const sheet = await openOn(MESSAGE);
		expect(now(sheet).canSend).toBe(false);
		await send(sheet);
		await say(sheet, "something_else", " \n ");
		expect(now(sheet).canSend).toBe(false);
		await send(sheet);
		expect(phone.tell).not.toHaveBeenCalled();
		await say(sheet, "something_else", " They follow me. ");
		expect(now(sheet).canSend).toBe(true);
		await send(sheet);
		expect(server.reports[0]?.args).toMatchObject({
			otherText: "They follow me.",
		});
	});

	it("says how much still fits only near the end", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "something_else", "a".repeat(899));
		expect(now(sheet).left).toBeUndefined();
		await say(sheet, "something_else", "a".repeat(960));
		expect(now(sheet).left).toBe("40 characters left");
	});

	it("leaves out words written for another reason", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "something_else", "Never mind.");
		await say(sheet, "money");
		await send(sheet);
		expect(server.reports[0]?.args).toMatchObject({
			otherText: undefined,
			reason: "money",
		});
	});

	it("waits for a connection, and says so", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "harassment");
		server.online = false;
		sheet.rerender(null);
		expect(now(sheet).needs).toBe("Needs a connection");
		await send(sheet);
		expect(phone.tell).not.toHaveBeenCalled();
		expect(phone.toast).toHaveBeenCalledWith("Needs a connection");
	});

	it("takes a second tap for the first", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "harassment");
		const { actions } = sheet.result();
		await act(async () => {
			actions.send();
			actions.send();
			await settle();
		});
		expect(phone.tell).toHaveBeenCalledOnce();
	});

	it("sends nothing as the next account on the phone", async () => {
		const app = await launch(ME);
		const sheet = await app.openReport(MESSAGE);
		await say(sheet, "harassment");
		await app.signedInAs(SOMEONE_ELSE);
		await send(sheet);
		expect(phone.tell).not.toHaveBeenCalled();
	});
});

describe("one that didn't get through", () => {
	it("keeps what they chose and wrote, and makes one report of two tries", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "something_else", "They follow me.");
		server.losesAnswers = true;
		await send(sheet);
		expect(phone.toast).toHaveBeenCalledWith("Couldn't send your report", {
			description: "Check your connection and try again.",
			variant: "danger",
		});
		expect(now(sheet)).toMatchObject({
			reason: "something_else",
			sending: false,
			text: "They follow me.",
		});
		server.losesAnswers = false;
		await send(sheet);
		expect(sheet.result().state.phase).toBe("sent");
		expect(server.reports).toHaveLength(1);
	});

	it("makes one report of two tries that also block", async () => {
		const sheet = await openOn(PERSON);
		await alsoBlock(sheet);
		await say(sheet, "harassment");
		server.losesAnswers = true;
		await send(sheet);
		server.losesAnswers = false;
		// The first one got through, and the chat has its block.
		riverIs({ youBlocked: true });
		sheet.rerender(null);
		await send(sheet);
		expect(server.reports).toHaveLength(1);
	});

	it("is another report once they say something else", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "harassment");
		server.losesAnswers = true;
		await send(sheet);
		server.losesAnswers = false;
		await say(sheet, "money");
		await send(sheet);
		expect(server.reports).toHaveLength(2);
	});

	it("says when to try again after too many", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "harassment");
		refuse("rate_limited");
		await send(sheet);
		expect(phone.toast).toHaveBeenCalledWith("You've sent a lot of reports", {
			description: "Try again in an hour.",
			variant: "danger",
		});
		expect(now(sheet).reason).toBe("harassment");
	});

	it.each(["not_reportable", "message_unavailable"])(
		"offers to report the person when the message can't be (%s)",
		async (code) => {
			const sheet = await openOn(MESSAGE);
			await say(sheet, "harassment");
			refuse(code);
			await send(sheet);
			expect(sheet.result().state).toEqual({
				body: "It was deleted too long ago. You can still report River.",
				phase: "not held",
				them: "River",
				title: "This message can't be reported any more",
			});
			server.refuseReport = undefined;
			await act(() => sheet.result().actions.reportThem());
			expect(now(sheet)).toMatchObject({
				reason: "harassment",
				title: "Why are you reporting River?",
			});
			await send(sheet);
			expect(server.reports.map(({ name }) => name)).toEqual(["reportPerson"]);
		}
	);

	it.each([
		[
			"a message of someone",
			MESSAGE,
			"This message can't be reported any more",
			"It was deleted too long ago.",
		],
		[
			"someone",
			PERSON,
			"This person can't be reported any more",
			"Their account was deleted too long ago.",
		],
	])(
		"offers nothing more where %s whose account is deleted can't be",
		async (_, about, title, body) => {
			riverIs({ counterpart: { deleted: true, nameShown: "Deleted account" } });
			const sheet = await openOn(about);
			await say(sheet, "harassment");
			refuse("not_reportable");
			await send(sheet);
			expect(sheet.result().state).toEqual({ body, phase: "not held", title });
		}
	);

	it.each<[ReportRoute, string, string]>([
		[MESSAGE, "chat_not_found", "This chat is no longer available"],
		[REQUEST, "chat_request_gone", "This request isn't here any more"],
	])("says what %o was about is gone", async (about, code, title) => {
		const sheet = await openOn(about);
		await say(sheet, "harassment");
		refuse(code);
		await send(sheet);
		expect(sheet.result().state).toMatchObject({ phase: "gone", title });
	});
});

/** Sends one whose answer comes, or doesn't, when the test says. */
const waits = (sheet: Sheet) => {
	const { promise, reject, resolve } = Promise.withResolvers<object>();
	phone.tell.mockReturnValue(promise);
	act(() => {
		sheet.result().actions.send();
	});
	return { reject, resolve };
};

describe("while it is on its way", () => {
	it("takes nothing more, which would be lost or make another report", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "something_else", "They follow me.");
		const { reject } = waits(sheet);
		await say(sheet, "money", "They follow me. And more");
		await alsoBlock(sheet);
		expect(now(sheet)).toMatchObject({
			block: { on: false },
			reason: "something_else",
			text: "They follow me.",
		});
		reject(new Error("Connection lost"));
		await settle();
		await say(sheet, "something_else", "They follow me. And more");
		expect(now(sheet).text).toBe("They follow me. And more");
	});

	it("shows them as they were, though the chat has the block first", async () => {
		const sheet = await openOn(PERSON);
		await alsoBlock(sheet);
		await say(sheet, "harassment");
		waits(sheet);
		riverIs({ youBlocked: true });
		sheet.rerender(null);
		expect(now(sheet)).toMatchObject({ block: { on: true }, sending: true });
	});

	it.each([true, false])(
		"tells the next account on the phone nothing (it got through: %s)",
		async (through) => {
			const app = await launch(ME);
			const sheet = await app.openReport(MESSAGE);
			await say(sheet, "harassment");
			const { reject, resolve } = waits(sheet);
			await app.signedInAs(SOMEONE_ELSE);
			sheet.unmount();
			if (through) {
				resolve({ blocked: false });
			} else {
				reject(new Error("Connection lost"));
			}
			await settle();
			expect(phone.toast).not.toHaveBeenCalled();
		}
	);

	it("says in a toast what went wrong where they closed it first", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "harassment");
		const { reject } = waits(sheet);
		sheet.unmount();
		reject(new ConvexError({ code: "message_unavailable", message: "No." }));
		await settle();
		// A better connection wouldn't change the server's no.
		expect(phone.toast).toHaveBeenCalledWith("Couldn't send your report", {
			description: undefined,
			variant: "danger",
		});
	});
});

describe("what goes while it is open", () => {
	it("asks for nothing while Chat v1 is off, and says so", async () => {
		const sheet = await openOn(PERSON);
		server.live = false;
		sheet.rerender(null);
		expect(sheet.result().state.phase).toBe("gone");
	});

	it("has nothing to say of their own page", async () => {
		server.xolacers = { ash: { ...ASH, isSelf: true } };
		expect((await openOn(PAGE)).result().state.phase).toBe("gone");
	});

	it("still reports in a chat taken from them as they write, with no block to make there", async () => {
		const sheet = await openOn(PERSON);
		await say(sheet, "harassment");
		sheet.result().actions.block(true);
		server.chats = {};
		sheet.rerender(null);
		expect(sheet.result().state).toMatchObject({
			block: undefined,
			phase: "asking",
			title: "Why are you reporting River?",
		});
		await send(sheet);
		expect(sheet.result().state.phase).toBe("sent");
		expect(server.reports[0]?.args).toMatchObject({ alsoBlock: false });
	});

	it("says so when the server no longer takes a report of it", async () => {
		const sheet = await openOn(PERSON);
		await say(sheet, "harassment");
		server.chats = {};
		sheet.rerender(null);
		refuse("chat_not_found");
		await send(sheet);
		expect(sheet.result().state).toMatchObject({
			phase: "gone",
			title: "This chat is no longer available",
		});
	});

	it("still reports who sent a request that lapses, or a Xolacer whose page goes", async () => {
		const asker = await openOn(REQUEST);
		server.requests = [];
		asker.rerender(null);
		expect(now(asker).name).toBe(ASKER.name);
		const page = await openOn(PAGE);
		server.xolacers = {};
		page.rerender(null);
		expect(now(page).name).toBe("Ash");
	});
});

describe("blocking them too", () => {
	it("is left out unless they ask for it", async () => {
		const sheet = await openOn(PERSON);
		expect(now(sheet).block).toMatchObject({ on: false });
		await alsoBlock(sheet);
		await say(sheet, "harassment");
		await send(sheet);
		expect(server.reports[0]?.args).toMatchObject({ alsoBlock: true });
	});

	it("isn't offered twice", async () => {
		riverIs({ youBlocked: true });
		const sheet = await openOn(MESSAGE);
		expect(now(sheet).block).toBeUndefined();
		await alsoBlock(sheet);
		await say(sheet, "harassment");
		await send(sheet);
		expect(server.reports[0]?.args).toMatchObject({ alsoBlock: false });
	});

	/** The first try blocks them, and its answer is lost. */
	const lostBlock = async (about: ReportRoute) => {
		const sheet = await openOn(about);
		await alsoBlock(sheet);
		await say(sheet, "harassment");
		server.losesAnswers = true;
		await send(sheet);
		server.losesAnswers = false;
		await act(() => sheet.result().actions.block(false));
		return sheet;
	};

	it.each<[ReportRoute, string, unknown]>([
		[REQUEST, ASKER.name, "/connect"],
		[PAGE, "Ash", { params: {}, pathname: "/xolacers" }],
	])(
		"says so after all when a try whose answer was lost did it (%o)",
		async (about, name, leavesTo) => {
			const sheet = await lostBlock(about);
			await send(sheet);
			expect(server.reports.at(-1)?.args.alsoBlock).toBe(false);
			expect(sheet.result().state).toEqual({
				also: `You blocked ${name}`,
				body: "A person at Xolace will look into it.",
				phase: "sent",
			});
			await close(sheet);
			expect(phone.went).toEqual([leavesTo]);
		}
	);

	it("says it in the toast too, where they closed the sheet first", async () => {
		await closedFirst(await lostBlock(PAGE), true);
		expect(phone.toast).toHaveBeenLastCalledWith("Thanks for telling us", {
			description: "You blocked Ash",
		});
	});

	it("never says so of a try that didn't reach the server", async () => {
		const sheet = await openOn(PAGE);
		await alsoBlock(sheet);
		await say(sheet, "harassment");
		phone.tell.mockRejectedValueOnce(new Error("Connection lost"));
		await send(sheet);
		await act(() => sheet.result().actions.block(false));
		await send(sheet);
		expect(sheet.result().state).toMatchObject({
			also: undefined,
			phase: "sent",
		});
	});

	it("says nothing of it after a try that did what they asked, or a block from before", async () => {
		const sheet = await openOn(PAGE);
		await alsoBlock(sheet);
		await say(sheet, "harassment");
		await send(sheet);
		expect(sheet.result().state).toMatchObject({ also: undefined });
		riverIs({ youBlocked: true });
		const again = await openOn(PERSON);
		await say(again, "harassment");
		await send(again);
		expect(again.result().state).toMatchObject({ also: undefined });
	});

	it("says what a block does where they are", async () => {
		const body = async (about: ReportRoute) =>
			now(await openOn(about)).block?.body;
		riverIs({ role: "xolacer" });
		expect(await body(PERSON)).toBe(
			"The chat ends for good, and you can't start another. You can both still read it. River isn't told you blocked them."
		);
		// Whatever else stops them there.
		riverIs({ composer: { state: "restricted" }, status: "closed" });
		expect(await body(PERSON)).toBe(
			"This is for good, and you can't start another chat. You can both still read this one. River isn't told you blocked them."
		);
		expect(await body(REQUEST)).toBe(
			`Their request is declined, and they can't ask you again. ${ASKER.name} isn't told you blocked them.`
		);
		expect(await body(PAGE)).toBe(
			"You won't see Ash here again, and you two can't start a chat. Ash isn't told you blocked them."
		);
	});
});

/** Closes it with the report on its way, which then gets through. */
const closedFirst = async (sheet: Sheet, blocked = false) => {
	const { promise, resolve } = Promise.withResolvers<object>();
	phone.tell.mockReturnValue(promise);
	act(() => {
		sheet.result().actions.send();
	});
	sheet.unmount();
	resolve({ blocked });
	await settle();
};

describe("closing it", () => {
	const sent = async (about: ReportRoute, blocks: boolean) => {
		const sheet = await openOn(about);
		if (blocks) {
			await alsoBlock(sheet);
		}
		await say(sheet, "harassment");
		await send(sheet);
		await close(sheet);
		return phone.went;
	};

	it.each([MESSAGE, PERSON, REQUEST, PAGE])(
		"goes back to where they were (%o)",
		async (about) => {
			expect(await sent(about, false)).toEqual(["back"]);
		}
	);

	it("goes back to the chat after a block, and leaves what went with it", async () => {
		expect(await sent(PERSON, true)).toEqual(["back"]);
		phone.went = [];
		expect(await sent(REQUEST, true)).toEqual(["/connect"]);
		phone.went = [];
		expect(await sent({ ...PAGE, writing: "1" }, true)).toEqual([
			{ params: { writing: "1" }, pathname: "/xolacers" },
		]);
	});

	it("does nothing on a second tap, as the sheet leaves", async () => {
		const sheet = await openOn(MESSAGE);
		phone.covered = true;
		await close(sheet);
		expect(phone.went).toEqual([]);
	});

	it("thanks them in a toast where they closed it before the answer", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "harassment");
		await closedFirst(sheet);
		expect(phone.toast).toHaveBeenCalledWith("Thanks for telling us", {});
	});
});

describe("a worry about their safety", () => {
	it("says that nobody can go to them, and opens Help", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "safety_concern");
		await send(sheet);
		expect(sheet.result().state).toEqual({
			body: "Xolace's team has this now, but we can't send anyone to them. If they're in danger, ask them to call their local emergency number.",
			phase: "sent",
		});
		await act(() => sheet.result().actions.openHelp());
		expect(phone.went).toEqual(["/crisis-resources"]);
	});

	it("says the same in a toast, long enough to read, where they closed it first", async () => {
		const sheet = await openOn(MESSAGE);
		await say(sheet, "safety_concern");
		await closedFirst(sheet);
		expect(phone.toast).toHaveBeenCalledWith("Thanks for telling us", {
			action: { label: "Get help now", onPress: expect.any(Function) },
			description:
				"Xolace's team has this now, but we can't send anyone to them. If they're in danger, ask them to call their local emergency number.",
			ms: 12_000,
		});
		await act(() => phone.toast.mock.lastCall?.[1].action.onPress());
		expect(phone.went).toEqual(["/crisis-resources"]);
	});
});

describe("a tapped notification closes it", () => {
	const opened = async () => {
		const app = await launch(ME);
		// The app's own copy, as it is after this start.
		const { canLetGo, keepWordsOf } = await import("@/lib/kept-words");
		return {
			app,
			mayClose: () => canLetGo(ROUTE),
			tapOver: (sheet: Sheet) => {
				const kept = keepWordsOf([ROUTE]);
				sheet.unmount();
				return kept;
			},
		};
	};
	const words = "They asked where I live";

	it("has their report as they left it, the next time they open it", async () => {
		const { app, mayClose, tapOver } = await opened();
		const sheet = await app.openReport(PERSON);
		await say(sheet, "something_else", words);
		await alsoBlock(sheet);
		expect(mayClose()).toBe(true);
		expect(tapOver(sheet)).toBe(true);
		expect(now(await app.openReport(PERSON))).toMatchObject({
			block: { on: true },
			reason: "something_else",
			text: words,
		});
	});

	it("keeps it for that report, and never for the next account", async () => {
		const { app, tapOver } = await opened();
		/** What it starts with. They close it again themselves. */
		const startsWith = async (about: ReportRoute) => {
			const sheet = await app.openReport(about);
			const { text } = now(sheet);
			sheet.unmount();
			return text;
		};
		const sheet = await app.openReport(PERSON);
		await say(sheet, "something_else", words);
		tapOver(sheet);
		expect(await startsWith(MESSAGE)).toBe("");
		await app.signedInAs(SOMEONE_ELSE);
		expect(await startsWith(PERSON)).toBe("");
		await app.signedInAs(ME);
		expect(await startsWith(PERSON)).toBe("");
	});

	it("has it back once, not after they closed the sheet themselves", async () => {
		const { app, tapOver } = await opened();
		const sheet = await app.openReport(PERSON);
		await say(sheet, "something_else", words);
		tapOver(sheet);
		const again = await app.openReport(PERSON);
		expect(now(again).text).toBe(words);
		again.unmount();
		expect(now(await app.openReport(PERSON)).text).toBe("");
	});

	it("is still one report, sent again after its answer was lost", async () => {
		const { app, tapOver } = await opened();
		const sheet = await app.openReport(PERSON);
		await say(sheet, "harassment");
		server.losesAnswers = true;
		await send(sheet);
		tapOver(sheet);
		server.losesAnswers = false;
		const again = await app.openReport(PERSON);
		await send(again);
		expect(again.result().state.phase).toBe("sent");
		expect(server.reports).toHaveLength(1);
	});

	it("keeps nothing of an empty one", async () => {
		const { app, tapOver } = await opened();
		expect(tapOver(await app.openReport(PERSON))).toBe(false);
	});

	it.each<[string, (sheet: Sheet) => Promise<void> | void]>([
		[
			"refused as gone",
			(sheet) => {
				refuse("chat_not_found");
				return send(sheet);
			},
		],
		[
			"taken from them",
			(sheet) => {
				server.chats = {};
				sheet.rerender(null);
			},
		],
	])(
		"keeps nothing of one %s, which can't be opened again",
		async (_, goes) => {
			const { app, tapOver } = await opened();
			const sheet = await app.openReport(PERSON);
			await say(sheet, "something_else", words);
			await goes(sheet);
			expect(tapOver(sheet)).toBe(false);
		}
	);

	it("leaves it open while it shows help for a worry, also before Send", async () => {
		const { app, mayClose, tapOver } = await opened();
		const sheet = await app.openReport(PERSON);
		await say(sheet, "safety_concern");
		expect(mayClose()).toBe(false);
		await say(sheet, "something_else", words);
		expect(mayClose()).toBe(true);
		expect(tapOver(sheet)).toBe(true);
	});

	it("leaves that help open over a chat taken from them, which they can still report", async () => {
		const { app, mayClose } = await opened();
		const sheet = await app.openReport(PERSON);
		await say(sheet, "safety_concern");
		server.chats = {};
		sheet.rerender(null);
		expect(sheet.result().state.phase).toBe("asking");
		expect(mayClose()).toBe(false);
	});

	it.each(["chat_not_found", "message_unavailable"])(
		"closes once that help is gone, refused as %s",
		async (code) => {
			const { app, mayClose } = await opened();
			const sheet = await app.openReport(MESSAGE);
			await say(sheet, "safety_concern");
			refuse(code);
			await send(sheet);
			expect(sheet.result().state.phase).not.toBe("asking");
			expect(mayClose()).toBe(true);
		}
	);

	it.each([
		["harassment", true],
		["safety_concern", false],
	] as const)(
		"leaves it open while it sends %s, then only if it shows help",
		async (reason, closes) => {
			const { app, mayClose } = await opened();
			const sheet = await app.openReport(PERSON);
			await say(sheet, reason);
			const { resolve } = waits(sheet);
			sheet.rerender(null);
			expect(mayClose()).toBe(false);
			resolve({ blocked: false });
			await settle();
			expect(sheet.result().state.phase).toBe("sent");
			expect(mayClose()).toBe(closes);
		}
	);
});
