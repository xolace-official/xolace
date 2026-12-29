/** A request's card: what it does with each answer, and with a request that goes away. */
import { ConvexError } from "convex/values";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REQUESTS } from "../dev/fixtures";
import { launch, ME, phone, SOMEONE_ELSE, server, settle } from "../dev/phone";

const [SOON, LATER] = REQUESTS;

type Card = Awaited<
	ReturnType<Awaited<ReturnType<typeof launch>>["openRequest"]>
>;

const openCard = async (id: string = SOON.requestId) =>
	(await launch(ME)).openRequest(id);
const tap = async (card: Card, answer: "accept" | "block" | "decline") => {
	await act(() => card.result().actions[answer]());
	await settle();
	card.rerender(null);
};
/** They choose Decline when they are asked whether they mean it. */
const confirm = async (card: Card) => {
	const [, , buttons] = phone.alert.mock.calls.at(-1) ?? [];
	act(() => {
		buttons.at(-1).onPress();
	});
	await settle();
	card.rerender(null);
};
const toasts = async () => {
	const { toast } = await import("@/components/shared/toast");
	return vi.mocked(toast).mock.calls;
};

beforeEach(() => {
	phone.minute = SOON.requestExpiresAt - 60_000;
	server.requests = [...REQUESTS];
});

describe("accepting", () => {
	it("opens the chat in the card's place, as the account the card was opened in", async () => {
		const card = await openCard();
		await tap(card, "accept");
		expect(phone.accept.mock.calls).toEqual([
			[{ clerkUserId: ME, requestId: "first" }],
		]);
		expect(phone.went).toEqual([
			{
				params: { conversationId: "river" },
				pathname: "/chat/[conversationId]",
			},
		]);
		// Not "gone" while the chat opens over it.
		expect(card.result().state).toMatchObject({
			answering: "accept",
			phase: "ready",
		});
	});

	it("takes a second tap for the first", async () => {
		const card = await openCard();
		const { actions } = card.result();
		await act(async () => {
			actions.accept();
			actions.accept();
			await settle();
		});
		expect(phone.accept).toHaveBeenCalledOnce();
		expect(phone.went).toHaveLength(1);
	});

	it("puts Connect beneath the chat where a link opened the card", async () => {
		phone.startedHere = true;
		const card = await openCard();
		await tap(card, "accept");
		expect(phone.went).toEqual(["/connect", "/chat/[conversationId]"]);
	});

	it("doesn't pull them away from what has opened over the card", async () => {
		const card = await openCard();
		phone.covered = true;
		await tap(card, "accept");
		expect(phone.went).toEqual([]);
		expect(card.result().state.phase).toBe("gone");
	});

	it("can be answered again after a ban that came first is lifted", async () => {
		const app = await launch(ME);
		const card = await app.openRequest(SOON.requestId);
		let refuse: (error: Error) => void = () => undefined;
		phone.accept.mockReturnValueOnce(
			new Promise((_, reject) => {
				refuse = reject;
			})
		);
		act(() => {
			card.result().actions.accept();
		});
		server.banned = true;
		await app.update();
		refuse(new ConvexError({ code: "banned" }));
		await settle();
		expect(await toasts()).toEqual([]);
		server.banned = false;
		await app.update();
		card.rerender(null);
		expect(card.result().state).toMatchObject({
			answering: undefined,
			phase: "ready",
		});
		await tap(card, "accept");
		expect(phone.accept).toHaveBeenCalledTimes(2);
	});

	it("keeps the request when they are full, and says so", async () => {
		server.refuseAnswer = () => {
			throw new ConvexError({ code: "xolacer_full", max: 8 });
		};
		const card = await openCard();
		await tap(card, "accept");
		expect(card.result().state).toMatchObject({
			answering: undefined,
			phase: "ready",
		});
		expect(await toasts()).toEqual([
			[
				"Couldn't accept this",
				expect.objectContaining({
					description: expect.stringContaining("You have 8 chats open"),
				}),
			],
		]);
		expect(phone.went).toEqual([]);
	});

	it("says it's gone when the server has it no more", async () => {
		server.refuseAnswer = () => {
			throw new ConvexError({ code: "chat_request_gone" });
		};
		const card = await openCard();
		await tap(card, "accept");
		expect(card.result().state.phase).toBe("gone");
		expect(await toasts()).toEqual([]);
	});

	it("sends nothing before the phone is connected, for Convex would send it later", async () => {
		const card = await openCard();
		server.online = false;
		phone.notices = "not connected";
		card.rerender(null);
		await tap(card, "accept");
		expect(phone.accept).not.toHaveBeenCalled();
		expect(await toasts()).toEqual([["Needs a connection"]]);
	});
});

describe("declining", () => {
	it("asks first, then leaves", async () => {
		const card = await openCard();
		await tap(card, "decline");
		expect(phone.decline).not.toHaveBeenCalled();
		await confirm(card);
		expect(phone.decline.mock.calls).toEqual([
			[{ clerkUserId: ME, requestId: "first" }],
		]);
		expect(phone.went).toEqual(["back"]);
	});

	it("isn't handed to Convex when the connection dropped as they were asked", async () => {
		const card = await openCard();
		await tap(card, "decline");
		server.online = false;
		card.rerender(null);
		await confirm(card);
		expect(phone.decline).not.toHaveBeenCalled();
		expect(card.result().state).toMatchObject({
			needs: "Needs a connection",
			phase: "ready",
		});
	});

	it("leads to Connect where a link opened the card, with nothing beneath it", async () => {
		phone.startedHere = true;
		const card = await openCard();
		await tap(card, "decline");
		await confirm(card);
		expect(phone.went).toEqual(["/connect"]);
	});
});

describe("blocking whoever asks", () => {
	const blocks = () => phone.acted.filter(({ name }) => name === "blockAsker");

	it("asks first, says what it does, then leaves", async () => {
		const card = await openCard();
		await tap(card, "block");
		expect(phone.alert).toHaveBeenCalledWith(
			"Block Camper 7KQ2?",
			"Their request is declined, and they can't ask you again. Camper 7KQ2 isn't told you blocked them.",
			expect.anything()
		);
		expect(blocks()).toEqual([]);
		await confirm(card);
		expect(blocks()).toEqual([
			{ args: { clerkUserId: ME, requestId: "first" }, name: "blockAsker" },
		]);
		expect(await toasts()).toEqual([["You blocked Camper 7KQ2"]]);
		expect(phone.went).toEqual(["back"]);
	});

	it("isn't handed to Convex when the connection dropped as they were asked", async () => {
		const card = await openCard();
		await tap(card, "block");
		server.online = false;
		card.rerender(null);
		await confirm(card);
		expect(blocks()).toEqual([]);
	});

	it("says so when it didn't happen, and stays", async () => {
		server.refuseBlock = () => {
			throw new Error("Connection lost");
		};
		const card = await openCard();
		await tap(card, "block");
		await confirm(card);
		expect(await toasts()).toEqual([
			[
				"Couldn't save that",
				{
					description: "Check your connection and try again.",
					variant: "danger",
				},
			],
		]);
		expect(phone.went).toEqual([]);
		expect(card.result().state).toMatchObject({ phase: "ready" });
	});

	it.each([true, false])(
		"tells the next account on the phone nothing (they were blocked: %s)",
		async (through) => {
			const { promise, reject, resolve } = Promise.withResolvers<void>();
			server.refuseBlock = () => promise;
			const app = await launch(ME);
			const card = await app.openRequest(SOON.requestId);
			await tap(card, "block");
			await confirm(card);
			await app.signedInAs(SOMEONE_ELSE);
			if (through) {
				resolve();
			} else {
				reject(new Error("Connection lost"));
			}
			await settle();
			expect(await toasts()).toEqual([]);
			expect(phone.went).toEqual([]);
		}
	);

	it("opens the report sheet on the request, once", async () => {
		const card = await openCard();
		await act(() => card.result().actions.report());
		phone.covered = true;
		await act(() => card.result().actions.report());
		expect(phone.went).toEqual(["/chat/report"]);
		expect(phone.params).toEqual({ requestId: "first" });
	});
});

it("says how long is left by the server's clock, which each screen asks for", async () => {
	const app = await launch(ME);
	// This phone runs 20 minutes fast.
	server.clockAhead = -20 * 60_000;
	const left = { text: "Expires in 21 min" };
	const card = await app.openRequest(SOON.requestId);
	expect(card.result().state).toMatchObject({ request: { left } });
	expect((await app.connect()).requests[0]).toMatchObject({ left });
});

describe("a request that goes away", () => {
	it("can still be answered on a phone whose clock runs fast", async () => {
		phone.minute = SOON.requestExpiresAt + 5 * 60 * 60_000;
		const card = await openCard();
		expect(card.result().state.phase).toBe("ready");
		await tap(card, "accept");
		expect(phone.accept).toHaveBeenCalledOnce();
		expect(phone.went).toHaveLength(1);
	});

	it("is gone within the minute it lapses, from the card and the list, swept or not", async () => {
		const app = await launch(ME);
		const card = await app.openRequest(SOON.requestId);
		const list = await app.inConnect();
		const minuteTurns = (at: number) => {
			vi.setSystemTime(at);
			phone.minute = at;
			card.rerender(null);
			list.rerender(null);
			return list.result().state.requests.map(({ id }) => id);
		};
		expect(minuteTurns(SOON.requestExpiresAt - 1)).toEqual(["first", "second"]);
		expect(card.result().state.phase).toBe("ready");
		expect(minuteTurns(SOON.requestExpiresAt)).toEqual(["second"]);
		expect(card.result().state.phase).toBe("gone");
		expect(minuteTurns(LATER.requestExpiresAt)).toEqual([]);
	});

	it("stays as it was while the next minute's answer is on its way", async () => {
		const app = await launch(ME);
		const card = await app.openRequest(SOON.requestId);
		const list = await app.inConnect();
		server.online = false;
		phone.minute += 60_000;
		card.rerender(null);
		list.rerender(null);
		expect(card.result().state.phase).toBe("ready");
		expect(list.result().state.requests).toHaveLength(2);
	});

	it("isn't gone for an older answer that came before it, as when its push opens the card", async () => {
		const app = await launch(ME);
		server.requests = [LATER];
		await app.inConnect();
		server.requests = [SOON, LATER];
		server.online = false;
		server.statusHeld = true;
		phone.minute += 60_000;
		vi.setSystemTime(Date.now() + 60_000);
		const card = await app.openRequest(SOON.requestId);
		expect(card.result().state.phase).toBe("loading");
		await app.comesBack(card);
		expect(card.result().state.phase).toBe("ready");
	});

	it("isn't gone for the answer Convex still has, before the phone knows the connection died", async () => {
		const app = await launch(ME);
		server.requests = [LATER];
		await app.inConnect();
		server.requests = [SOON, LATER];
		server.online = false;
		server.statusHeld = true;
		phone.notices = "nothing";
		vi.setSystemTime(Date.now() + 1000);
		const card = await app.openRequest(SOON.requestId);
		expect(card.result().state.phase).toBe("loading");
		await app.comesBack(card);
		expect(card.result().state.phase).toBe("ready");
	});

	it("is gone once chat is switched off", async () => {
		const card = await openCard();
		server.live = false;
		card.rerender(null);
		expect(card.result().state.phase).toBe("gone");
	});

	it("is gone once their other phone answers it", async () => {
		const card = await openCard();
		server.requests = [LATER];
		card.rerender(null);
		expect(card.result().state.phase).toBe("gone");
	});

	it("says so to a screen reader once, and never over Help", async () => {
		const card = await openCard();
		const covers = (covered: boolean) => {
			phone.covered = covered;
			card.rerender(null);
		};
		covers(true);
		server.requests = [LATER];
		card.rerender(null);
		expect(card.result().state.phase).toBe("gone");
		expect(phone.announce).not.toHaveBeenCalled();
		covers(false);
		covers(true);
		covers(false);
		expect(phone.announce.mock.calls).toEqual([
			[
				"This request isn't here any more. It may have expired, or it's been answered already.",
				{ queue: true },
			],
		]);
	});

	it("is gone from an old link, but only once the server has said so", async () => {
		server.online = false;
		const waiting = await openCard("answered long ago");
		expect(waiting.result().state.phase).toBe("loading");
		server.online = true;
		waiting.rerender(null);
		expect(waiting.result().state.phase).toBe("gone");
	});
});

it("shows them over the chats until the last is answered", async () => {
	const app = await launch(ME);
	const list = await app.inConnect();
	const waiting = () => list.result().state.requests.map(({ name }) => name);
	expect(waiting()).toEqual(["Camper 7KQ2", "Camper M3XD"]);
	server.requests = [];
	list.rerender(null);
	expect(waiting()).toEqual([]);
});
