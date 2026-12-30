/** The rating sheet: when it rises over a chat by itself, and what it does with the stars. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { message } from "../dev/fixtures";
import {
	type Chat,
	launch,
	ME,
	pass,
	phone,
	server,
	settle,
} from "../dev/phone";
import type { ServerItem } from "../item-text";
import { NO_DRAFT } from "../outbox/drafts";
import type { HoldRating } from "./use-rises";

const SHEET = "/chat/rate/[conversationId]";
const river = () => server.chats.river as Chat;
type Status = "closed" | "open" | "resting";

/** The server has it open, resting or ended, and says so to this phone. */
function chatIs(status: Status, fields: Partial<Chat["thread"]> = {}) {
	const state = { closed: "ended", open: "can_send", resting: "resting" }[
		status
	];
	server.chats.river = {
		...river(),
		thread: {
			...river().thread,
			composer: { state } as Chat["thread"]["composer"],
			status: status as Chat["thread"]["status"],
			...fields,
		},
	};
}
const asked = () => phone.acted.filter(({ name }) => name === "asked");
const openRiver = async () => (await launch(ME)).open("river");
type Thread = Awaited<ReturnType<typeof openRiver>>;
/** More than long enough to read that the chat stopped. */
const aMoment = async (thread: Thread) => {
	thread.rerender(null);
	await pass(5000);
	thread.rerender(null);
};

describe("rising by itself", () => {
	beforeEach(() => {
		chatIs("resting");
		server.ratings = { river: { rises: true } };
	});

	it("comes a moment after the chat rests under them, and the server hears of it", async () => {
		chatIs("open");
		server.ratings = { river: { rises: false } };
		const thread = await openRiver();
		chatIs("resting");
		server.ratings = { river: { rises: true } };
		thread.rerender(null);
		await pass(500);
		expect(phone.went).toEqual([]);
		await aMoment(thread);
		expect(phone.went).toEqual([SHEET]);
		expect(phone.params).toEqual({ by: "itself", conversationId: "river" });
		expect(asked()).toEqual([
			{ args: { clerkUserId: ME, conversationId: "river" }, name: "asked" },
		]);
	});

	it("comes the next time they are in one that ended without them", async () => {
		chatIs("closed");
		await aMoment(await openRiver());
		expect(phone.went).toEqual([SHEET]);
	});

	it("comes once, though the server is slow to hear of it", async () => {
		const thread = await openRiver();
		await aMoment(thread);
		phone.covered = true;
		thread.rerender(null);
		phone.covered = false;
		await aMoment(thread);
		expect(phone.went).toEqual([SHEET]);
	});

	it("doesn't come where the server says not to", async () => {
		server.ratings = { river: { rises: false } };
		await aMoment(await openRiver());
		expect(phone.went).toEqual([]);
	});

	it.each<[string, () => void, () => void]>([
		[
			"another screen, Help above all",
			() => {
				phone.covered = true;
			},
			() => {
				phone.covered = false;
			},
		],
		[
			"the keyboard",
			() => {
				phone.keyboard = true;
			},
			() => {
				phone.keyboard = false;
			},
		],
		[
			"a phone that isn't connected",
			() => {
				phone.notices = "not connected";
			},
			() => {
				phone.notices = "all";
			},
		],
	])("waits for %s", async (_, comes, goes) => {
		const thread = await openRiver();
		comes();
		await aMoment(thread);
		expect(phone.went).toEqual([]);
		expect(asked()).toEqual([]);
		goes();
		await aMoment(thread);
		expect(phone.went).toEqual([SHEET]);
	});

	it("doesn't come after a report whose sheet they closed before the answer", async () => {
		const { promise, resolve } = Promise.withResolvers<object>();
		phone.tell.mockReturnValue(promise);
		const app = await launch(ME);
		phone.covered = true;
		const thread = await app.open("river");
		const sheet = await app.openReport({ conversationId: "river" });
		act(() => sheet.result().actions.choose("harassment"));
		act(() => {
			sheet.result().actions.send();
		});
		sheet.unmount();
		phone.covered = false;
		await aMoment(thread);
		expect(phone.went).toEqual([]);
		thread.unmount();
		resolve({ blocked: false });
		await settle();
		await aMoment(await app.open("river"));
		expect(phone.went).toEqual([SHEET]);
	});

	it.each([true, false])(
		"never covers the toast that says what became of a report (it got through: %s)",
		async (through) => {
			const { promise, reject, resolve } = Promise.withResolvers<object>();
			phone.tell.mockReturnValue(promise);
			const app = await launch(ME);
			phone.covered = true;
			const thread = await app.open("river");
			const sheet = await app.openReport({ conversationId: "river" });
			act(() => sheet.result().actions.choose("harassment"));
			act(() => {
				sheet.result().actions.send();
			});
			sheet.unmount();
			phone.covered = false;
			thread.rerender(null);
			await pass(500);
			if (through) {
				resolve({ blocked: false });
			} else {
				reject(new Error("Connection lost"));
			}
			await settle();
			expect(phone.toast).toHaveBeenCalledOnce();
			await aMoment(thread);
			expect(phone.went).toEqual([]);
			thread.unmount();
			await aMoment(await app.open("river"));
			expect(phone.went).toEqual([SHEET]);
		}
	);

	it("comes once they have read the thanks in the report sheet itself", async () => {
		const app = await launch(ME);
		phone.covered = true;
		const thread = await app.open("river");
		const sheet = await app.openReport({ conversationId: "river" });
		act(() => sheet.result().actions.choose("harassment"));
		await act(() => sheet.result().actions.send());
		await settle();
		sheet.unmount();
		phone.covered = false;
		await aMoment(thread);
		expect(phone.went).toEqual([SHEET]);
	});

	it("still waits for a report on its way when they leave the chat and come back", async () => {
		phone.tell.mockReturnValue(new Promise(() => undefined));
		const app = await launch(ME);
		const thread = await app.open("river");
		const sheet = await app.openReport({ conversationId: "river" });
		act(() => sheet.result().actions.choose("harassment"));
		act(() => {
			sheet.result().actions.send();
		});
		sheet.unmount();
		thread.unmount();
		await aMoment(await app.open("river"));
		expect(phone.went).toEqual([]);
	});

	it("never comes under the launch cover, nor for an account that signed out", async () => {
		const app = await launch(ME);
		const under = await app.open("river", { covered: true });
		await aMoment(under);
		expect(phone.went).toEqual([]);
		under.unmount();
		await app.open("river");
		await app.signedInAs(null);
		phone.went = [];
		await pass(5000);
		expect(phone.went).toEqual([]);
	});

	it("waits until every menu over the chat has closed", async () => {
		const thread = await openRiver();
		const hold = (...args: Parameters<HoldRating>) =>
			act(() => thread.result().actions.holdRating(...args));
		hold("message menu", true);
		hold("name menu", true);
		hold("name menu", false);
		await aMoment(thread);
		expect(phone.went).toEqual([]);
		hold("message menu", false);
		await aMoment(thread);
		expect(phone.went).toEqual([SHEET]);
	});

	const askBlock = (thread: Thread) => thread.result().actions.act("block");
	const askDelete = (thread: Thread) => {
		const { itemId } = river().items.find(({ mine }) => mine) ?? {};
		thread.result().actions.deleteMessage(itemId as never, true);
	};
	it.each([
		["before a block, until they cancel", askBlock, 0],
		["before a block, until it is done", askBlock, 1],
		["before a delete, until they cancel", askDelete, 0],
		["before a delete, until it is done", askDelete, 1],
	])("waits for the question %s", async (_, asks, button) => {
		const thread = await openRiver();
		await act(async () => asks(thread));
		await aMoment(thread);
		expect(phone.went).toEqual([]);
		await act(async () => {
			phone.alert.mock.lastCall?.[2][button].onPress();
			await settle();
		});
		await aMoment(thread);
		expect(phone.went).toEqual([SHEET]);
	});

	it("doesn't come while a block is on its way", async () => {
		const thread = await openRiver();
		await act(() => thread.result().actions.act("block"));
		server.online = false;
		act(() => {
			phone.alert.mock.lastCall?.[2][1].onPress();
		});
		phone.notices = "nothing";
		await aMoment(thread);
		expect(phone.went).toEqual([]);
	});

	describe("while a crisis card may still come of what they wrote", () => {
		const has = (...items: ServerItem[]) => {
			server.chats.river = { ...river(), items };
		};
		const mine = message(7, true, "I can't do this any more");

		it("waits for the check of a message", async () => {
			has({ ...mine, state: "pending" });
			const thread = await openRiver();
			await aMoment(thread);
			expect(phone.went).toEqual([]);
			has({ ...mine, state: "released" });
			await aMoment(thread);
			expect(phone.went).toEqual([SHEET]);
		});

		it("waits for the check of an edit", async () => {
			has({ ...mine, edit: { editId: "edit" as never, text: "Never mind" } });
			const thread = await openRiver();
			await aMoment(thread);
			expect(phone.went).toEqual([]);
			has(mine);
			await aMoment(thread);
			expect(phone.went).toEqual([SHEET]);
		});

		it.each<[string, (thread: Thread) => unknown]>([
			[
				"a message",
				(thread) => thread.result().actions.send("I can't do this any more"),
			],
			[
				"an edit",
				(thread) =>
					thread.result().actions.editMessage(mine.itemId, "Never mind"),
			],
		])("waits for %s that hasn't reached the server", async (_, sends) => {
			has(mine);
			chatIs("open");
			const thread = await openRiver();
			server.online = false;
			phone.notices = "nothing";
			act(() => {
				sends(thread);
			});
			chatIs("resting");
			await aMoment(thread);
			expect(phone.went).toEqual([]);
		});
	});

	it("leaves someone alone who was writing as it stopped, until they come back", async () => {
		chatIs("open");
		const app = await launch(ME);
		const thread = await app.open("river");
		act(() =>
			thread.result().actions.changeDraft(() => ({
				...NO_DRAFT,
				own: "I was going to say",
			}))
		);
		chatIs("resting");
		await aMoment(thread);
		expect(phone.went).toEqual([]);
		thread.unmount();
		await aMoment(await app.open("river"));
		expect(phone.went).toEqual([SHEET]);
	});

	it("never comes for its Xolacer, who isn't even asked about", async () => {
		chatIs("resting", { role: "xolacer" } as object);
		const thread = await openRiver();
		await aMoment(thread);
		expect(phone.went).toEqual([]);
		expect(thread.result().state.own?.rates).toBeUndefined();
	});
});

describe("the chat's menu", () => {
	it("has it for a chat they can rate, in other words once they have", async () => {
		const thread = await openRiver();
		expect(thread.result().state.own?.rates).toBeUndefined();
		server.ratings = { river: { rises: false } };
		thread.rerender(null);
		expect(thread.result().state.own?.rates).toBe("rate");
		server.ratings = { river: { rating: 4, rises: false } };
		thread.rerender(null);
		expect(thread.result().state.own?.rates).toBe("change_rating");
		await act(() => thread.result().actions.act("change_rating"));
		expect(phone.went).toEqual([SHEET]);
		expect(phone.params).toEqual({ conversationId: "river" });
		// Nobody asked the server for anything: the sheet does.
		expect(phone.acted).toEqual([]);
	});
});

describe("the sheet", () => {
	/** A check that ended after the message was let through (`FAIL_OPEN_AFTER_MS`) puts a card in the chat. */
	const cardComes = async (sheet: Sheet) => {
		server.ratings = { river: { cardCame: true, rises: false } };
		sheet.rerender(null);
		await act(settle);
	};

	it("that rose by itself makes way for a crisis card that comes late", async () => {
		const sheet = await (await launch(ME)).openRating("river", true);
		expect(phone.went).toEqual([]);
		await cardComes(sheet);
		expect(phone.went).toEqual(["back"]);
	});

	it("makes way once they are back from what had opened over it", async () => {
		const sheet = await (await launch(ME)).openRating("river", true);
		phone.covered = true;
		await cardComes(sheet);
		expect(phone.went).toEqual([]);
		phone.covered = false;
		act(() => {
			for (const then of phone.refocus) {
				then();
			}
		});
		expect(phone.went).toEqual(["back"]);
	});

	it("closes once when it was sent and a card came, both under another screen", async () => {
		const sheet = await (await launch(ME)).openRating("river", true);
		choose(sheet, 4);
		phone.covered = true;
		await send(sheet);
		await cardComes(sheet);
		expect(phone.went).toEqual([]);
		phone.covered = false;
		act(() => {
			for (const then of phone.refocus) {
				then();
			}
		});
		expect(phone.went).toEqual(["back"]);
	});

	it("stays for a card when they opened it from the menu", async () => {
		const sheet = await open();
		await cardComes(sheet);
		expect(phone.went).toEqual([]);
		expect(sheet.result().state.phase).toBe("ready");
	});

	const toasts = async () => {
		const { toast } = await import("@/components/shared/toast");
		return vi.mocked(toast).mock.calls;
	};
	type Sheet = Awaited<
		ReturnType<Awaited<ReturnType<typeof launch>>["openRating"]>
	>;
	const open = async (): Promise<Sheet> =>
		(await launch(ME)).openRating("river");
	const choose = (sheet: Sheet, stars: number) =>
		act(() => sheet.result().actions.choose(stars));
	const send = async (sheet: Sheet) => {
		await act(async () => {
			sheet.result().actions.send();
			await settle();
		});
		sheet.rerender(null);
	};

	beforeEach(() => {
		chatIs("resting");
		server.ratings = { river: { rises: false } };
	});

	it("sends the stars as the account it was opened in, says so and closes", async () => {
		const sheet = await open();
		expect(sheet.result().state).toMatchObject({
			changes: false,
			name: "River",
			phase: "ready",
			stars: undefined,
		});
		choose(sheet, 4);
		await send(sheet);
		expect(phone.rate.mock.calls).toEqual([
			[{ clerkUserId: ME, conversationId: "river", rating: 4 }],
		]);
		expect(phone.went).toEqual(["back"]);
		expect(await toasts()).toEqual([["Rating sent"]]);
		// Still "Send rating" while the sheet is on its way out.
		expect(sheet.result().state).toMatchObject({ changes: false });
	});

	it("opens on what they gave, to change it", async () => {
		server.ratings = { river: { rating: 2, rises: false } };
		const sheet = await open();
		expect(sheet.result().state).toMatchObject({ changes: true, stars: 2 });
		choose(sheet, 5);
		await send(sheet);
		expect(phone.rate).toHaveBeenCalledWith(
			expect.objectContaining({ rating: 5 })
		);
		expect(await toasts()).toEqual([["Rating updated"]]);
	});

	it("closes once they are back, when something had opened over it", async () => {
		const sheet = await open();
		choose(sheet, 4);
		phone.covered = true;
		await send(sheet);
		expect(phone.went).toEqual([]);
		phone.covered = false;
		await act(async () => {
			for (const then of phone.refocus) {
				then();
			}
			await settle();
		});
		expect(phone.went).toEqual(["back"]);
	});

	it("sends nothing without stars, and takes a second tap for the first", async () => {
		const sheet = await open();
		await send(sheet);
		expect(phone.rate).not.toHaveBeenCalled();
		choose(sheet, 3);
		const { actions } = sheet.result();
		await act(async () => {
			actions.send();
			actions.send();
			await settle();
		});
		expect(phone.rate).toHaveBeenCalledOnce();
	});

	it("says when it didn't get through, and keeps the stars to try again", async () => {
		const sheet = await open();
		choose(sheet, 3);
		server.refuseRating = () => {
			throw new Error("Server Error");
		};
		await send(sheet);
		expect(await toasts()).toEqual([
			[
				"Couldn't send your rating",
				{
					description: "Check your connection and try again.",
					variant: "danger",
				},
			],
		]);
		expect(phone.went).toEqual([]);
		expect(sheet.result().state).toMatchObject({ sending: false, stars: 3 });
		server.refuseRating = undefined;
		await send(sheet);
		expect(phone.went).toEqual(["back"]);
	});

	it("sends nothing while the phone isn't connected, now or later", async () => {
		const sheet = await open();
		choose(sheet, 3);
		phone.notices = "not connected";
		sheet.rerender(null);
		await send(sheet);
		expect(phone.rate).not.toHaveBeenCalled();
		expect(await toasts()).toEqual([["Needs a connection"]]);
		phone.notices = "all";
		sheet.rerender(null);
		await settle();
		expect(phone.rate).not.toHaveBeenCalled();
	});

	it("says that it can't be rated any more, whoever finds out first", async () => {
		const sheet = await open();
		choose(sheet, 3);
		server.refuseRating = () => {
			throw new ConvexError({ code: "not_rateable" });
		};
		await send(sheet);
		expect(sheet.result().state.phase).toBe("gone");
		expect(await toasts()).toEqual([]);

		const other = await open();
		expect(other.result().state.phase).toBe("ready");
		server.ratings = {};
		other.rerender(null);
		expect(other.result().state.phase).toBe("gone");
	});

	it("says nothing of a failure to whoever is signed in next", async () => {
		const app = await launch(ME);
		const sheet = await app.openRating("river");
		choose(sheet, 3);
		let fails: () => void = () => undefined;
		phone.rate.mockImplementation(
			() =>
				new Promise<void>((_, reject) => {
					fails = () => reject(new Error("Server Error"));
				})
		);
		await send(sheet);
		await app.signedInAs(null);
		await act(async () => {
			fails();
			await settle();
		});
		expect(await toasts()).toEqual([]);
	});

	it("does nothing for an account that signed out meanwhile", async () => {
		const app = await launch(ME);
		const sheet = await app.openRating("river");
		choose(sheet, 3);
		let answers: () => void = () => undefined;
		phone.rate.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					answers = resolve;
				})
		);
		await send(sheet);
		await app.signedInAs(null);
		await act(async () => {
			answers();
			await settle();
		});
		expect(await toasts()).toEqual([]);
		await send(sheet);
		expect(phone.rate).toHaveBeenCalledOnce();
	});

	it("can be sent again after a ban that came first is lifted", async () => {
		const app = await launch(ME);
		const sheet = await app.openRating("river");
		choose(sheet, 3);
		const { promise, resolve } = Promise.withResolvers<void>();
		phone.rate.mockReturnValueOnce(promise);
		await send(sheet);
		server.banned = true;
		await app.update();
		sheet.rerender(null);
		expect(sheet.result().state.phase).toBe("gone");
		resolve();
		await settle();
		expect(await toasts()).toEqual([]);
		server.banned = false;
		await app.update();
		sheet.rerender(null);
		expect(sheet.result().state).toMatchObject({
			phase: "ready",
			sending: false,
		});
		await send(sheet);
		expect(phone.rate).toHaveBeenCalledTimes(2);
	});

	it("closes on Not now without a word to the server, once for two taps", async () => {
		const sheet = await open();
		act(() => {
			sheet.result().actions.close();
			phone.covered = true;
			sheet.result().actions.close();
		});
		expect(phone.went).toEqual(["back"]);
		expect(phone.rate).not.toHaveBeenCalled();
	});
});
