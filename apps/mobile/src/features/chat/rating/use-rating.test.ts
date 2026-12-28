/** The rating sheet: when it rises over a chat by itself, and what it does with the stars. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	type Chat,
	launch,
	ME,
	pass,
	phone,
	server,
	settle,
} from "../dev/phone";
import { NO_DRAFT } from "../outbox/drafts";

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

	it("never comes under the launch cover, nor for an account that signed out", async () => {
		const app = await launch(ME);
		const under = await app.open("river", true);
		await aMoment(under);
		expect(phone.went).toEqual([]);
		under.unmount();
		await app.open("river");
		await app.signedInAs(null);
		phone.went = [];
		await pass(5000);
		expect(phone.went).toEqual([]);
	});

	it("waits for a message's open menu", async () => {
		const thread = await openRiver();
		act(() => thread.result().actions.holdRating(true));
		await aMoment(thread);
		expect(phone.went).toEqual([]);
		act(() => thread.result().actions.holdRating(false));
		await aMoment(thread);
		expect(phone.went).toEqual([SHEET]);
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
		// Nobody asked the server for anything: the sheet does.
		expect(phone.acted).toEqual([]);
	});
});

describe("the sheet", () => {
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
