/** What a chat tells a screen reader while something, such as Help or the app lock, is over it. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { card, message } from "../dev/fixtures";
import {
	type App,
	type Chat,
	chat,
	openedRiver,
	phone,
	server,
	settle,
} from "../dev/phone";
import type { ServerItem } from "../item-text";

type Screen = Awaited<ReturnType<App["open"]>>;

const WHY = { reason: "threat" as const, text: "It reads as a threat." };
const BLOCKED = "This message wasn't sent. It reads as a threat.";
const EDIT_BLOCKED = "Edit not sent. It reads as a threat.";
const CARD = "Xolace added a card to this chat. River can't see it.";
const RESTING = "This chat is resting";
const GONE = "This chat is no longer available";
const queued = (text: string) => [text, { queue: true }];

const THEIRS = message(3, false, "Now is good.");
const MINE = message(4, true, "Hi");
const PENDING: ServerItem = { ...MINE, state: "pending" };
const STOPPED: ServerItem = { ...MINE, blocked: WHY, state: "blocked" };
const EDITED: ServerItem = {
	...MINE,
	edit: { editId: "x" as never, text: "Find me at @river" },
};
const EDIT_STOPPED: ServerItem = {
	...MINE,
	edit: { blocked: WHY, editId: "x" as never, text: "Find me at @river" },
};
const HELP_CARD = card(MINE, { kind: "crisis_resources", resources: [] });

const shows = async (thread: Screen, ...items: ServerItem[]) => {
	(server.chats.river as Chat).items = items;
	thread.rerender(null);
	await settle();
};
const becomes = async (thread: Screen, composer: object) => {
	const river = server.chats.river as Chat;
	river.thread = {
		...river.thread,
		composer: composer as Chat["thread"]["composer"],
	};
	thread.rerender(null);
	await settle();
};
const covers = async (thread: Screen, covered: boolean) => {
	phone.covered = covered;
	thread.rerender(null);
	await settle();
};
const locks = async (thread: Screen, locked: boolean) => {
	phone.locked = locked;
	thread.rerender(null);
	await settle();
};
/** What can be over the chat. The app lock leaves it focused. */
const OVER = { Help: covers, "the app lock": locks };
const said = () => phone.announce.mock.calls;

/** River's chat, with these in it, and that over it. */
const under = async (over: typeof covers, ...items: ServerItem[]) => {
	server.chats.river = { ...chat("river", "River"), items };
	const app = await openedRiver();
	const thread = await app.open("river");
	await over(thread, true);
	return thread;
};
const underHelp = (...items: ServerItem[]) => under(covers, ...items);
/** They come back from it, and go there and back once more: nothing is said twice. */
const backAndForth = async (thread: Screen, over = covers) => {
	await over(thread, false);
	await over(thread, true);
	await over(thread, false);
};

describe.each(Object.entries(OVER))("a chat with %s over it", (_, over) => {
	it.each([
		["a blocked message", [PENDING, THEIRS], [STOPPED, THEIRS], BLOCKED],
		["a blocked edit", [EDITED, THEIRS], [EDIT_STOPPED, THEIRS], EDIT_BLOCKED],
		["a card", [MINE, THEIRS], [HELP_CARD, MINE, THEIRS], CARD],
	])(
		"keeps %s until they are back, and says it once",
		async (_what, before, after, line) => {
			const thread = await under(over, ...before);
			await shows(thread, ...after);
			expect(said()).toEqual([]);
			await backAndForth(thread, over);
			expect(said()).toEqual([queued(line)]);
		}
	);
});

describe("a chat with Help open over it", () => {
	it("says all of it in one go, since on Android the next would cut off the last", async () => {
		const thread = await underHelp(PENDING, THEIRS);
		await shows(thread, HELP_CARD, STOPPED, THEIRS);
		await becomes(thread, { state: "resting" });
		expect(said()).toEqual([]);
		await backAndForth(thread);
		expect(said()).toEqual([queued(`${BLOCKED} ${CARD} ${RESTING}`)]);
	});

	it("says nothing of a blocked message or edit that has gone since", async () => {
		const other = { ...EDITED, clientId: "other", itemId: "other" as never };
		const thread = await underHelp(PENDING, other, THEIRS);
		await shows(
			thread,
			STOPPED,
			{ ...EDIT_STOPPED, clientId: "other", itemId: "other" as never },
			THEIRS
		);
		// Deleted on their other phone. The server still says why the message was blocked.
		await shows(thread, { ...STOPPED, parts: [], removed: "deleted" }, THEIRS);
		await backAndForth(thread);
		expect(said()).toEqual([]);
	});

	it("says how the chat stands, and only where that has changed", async () => {
		const thread = await underHelp(MINE, THEIRS);
		await becomes(thread, { state: "resting" });
		await becomes(thread, { state: "can_send" });
		await backAndForth(thread);
		expect(said()).toEqual([]);
		await covers(thread, true);
		await becomes(thread, { state: "resting" });
		await becomes(thread, { state: "ended" });
		expect(said()).toEqual([]);
		await backAndForth(thread);
		expect(said()).toEqual([queued("This chat has ended")]);
	});

	it("says that it was taken from them, and nothing else of it", async () => {
		const thread = await underHelp(PENDING, THEIRS);
		await shows(thread, STOPPED, THEIRS);
		await becomes(thread, { state: "resting" });
		server.chats = {};
		thread.rerender(null);
		await settle();
		expect(thread.result().state.phase).toBe("gone");
		expect(said()).toEqual([]);
		await backAndForth(thread);
		expect(said()).toEqual([queued(GONE)]);
	});

	it("still ticks and counts as it did", async () => {
		const thread = await underHelp(PENDING, THEIRS);
		await shows(thread, message(5, false, "Ok"), MINE, THEIRS);
		expect(phone.tap).toHaveBeenCalledOnce();
		await backAndForth(thread);
		expect(phone.tap).toHaveBeenCalledOnce();
		expect(said()).toEqual([]);
	});
});

describe("a chat that can't reach Xolace", () => {
	const reach = async (thread: Screen, online: boolean) => {
		server.online = online;
		thread.rerender(null);
		await settle();
	};

	it("says so once, and again the next time it is lost", async () => {
		server.chats.river = { ...chat("river", "River"), items: [MINE, THEIRS] };
		const thread = await (await openedRiver()).open("river");
		await reach(thread, false);
		await reach(thread, false);
		expect(said()).toEqual([queued("Waiting for network…")]);
		await reach(thread, true);
		await reach(thread, false);
		expect(said()).toEqual([
			queued("Waiting for network…"),
			queued("Waiting for network…"),
		]);
	});

	it("waits until the chat is in front, and says nothing of a loss that is over", async () => {
		const thread = await underHelp(MINE, THEIRS);
		await reach(thread, false);
		await reach(thread, true);
		await backAndForth(thread);
		expect(said()).toEqual([]);
		await covers(thread, true);
		await reach(thread, false);
		expect(said()).toEqual([]);
		await backAndForth(thread);
		expect(said()).toEqual([queued("Waiting for network…")]);
	});
});

describe("an edit the server refuses", () => {
	const REFUSED = "Edit not sent.";
	const refuses = async (thread: Screen) => {
		const answer = Promise.withResolvers<null>();
		phone.edit.mockReturnValueOnce(answer.promise);
		await act(async () => {
			thread.result().actions.editMessage(MINE.itemId, "At ten");
			await settle();
		});
		return async () => {
			await act(async () => answer.reject(new ConvexError({ code: "ended" })));
			await settle();
		};
	};

	it.each(Object.entries(OVER))(
		"is told of once they are back from %s",
		async (_, over) => {
			const thread = await under(over, MINE, THEIRS);
			await over(thread, false);
			const answered = await refuses(thread);
			await over(thread, true);
			await answered();
			expect(said()).toEqual([]);
			await backAndForth(thread, over);
			expect(said()).toEqual([
				[expect.stringContaining(REFUSED), { queue: true }],
			]);
		}
	);

	it("is told of at once in front of them, and after they have left the chat", async () => {
		const thread = await underHelp(MINE, THEIRS);
		await covers(thread, false);
		await (await refuses(thread))();
		// Help may be over whatever they went to.
		const late = () => phone.announceAfterHelp.mock.calls;
		expect(late()).toEqual([[expect.stringContaining(REFUSED)]]);
		const answered = await refuses(thread);
		thread.unmount();
		await answered();
		expect(late()).toHaveLength(2);
		expect(said()).toEqual([]);
	});
});
