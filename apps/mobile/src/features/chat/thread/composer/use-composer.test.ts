/** What the field holds, and what is kept of it on the phone: through the composer's hook. */
import { CHAT_MESSAGE_MAX_CHARS } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { act } from "react";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { message } from "../../dev/fixtures";
import {
	type App,
	type Chat,
	launch,
	ME,
	openedRiver,
	pass,
	phone,
	SOMEONE_ELSE,
	server,
	settle,
	textsIn,
} from "../../dev/phone";
import type { TimelineItem } from "../../item-text";
import { type Editable, unsentWords } from "../../outbox/drafts";
import { editOf } from "../timeline/rows";
import type { FieldHandle } from "./composer-row-props";

const A = { itemId: "a" as TimelineItem["itemId"], text: "Call me" };
const B = { itemId: "b" as TimelineItem["itemId"], text: "Find me" };

/** River's thread, and its composer around a field that shows at once what it is given. */
async function writing(app: App) {
	const { useComposer } = await import("./use-composer");
	const thread = await app.open("river");
	const field: { current: FieldHandle | null } = { current: null };
	const composer = renderHook(
		() => useComposer(thread.result(), field),
		undefined
	);
	const { key, text } = composer.result().starts;
	const holds = { key, text };
	let waits = false;
	let comes: () => void = () => undefined;
	let focused = false;
	const put = (next: string) => {
		holds.text = next;
		composer.result().change(next, holds.key);
	};
	field.current = {
		focus: () => {
			focused = true;
		},
		insert: (what) => put(holds.text + what),
		show: (next, whose, keep) => {
			const typed = keep ? holds.text : "";
			holds.key = whose;
			put(next + typed);
		},
		takeOut: () => {
			const taken = holds.text;
			put("");
			return waits
				? new Promise((resolve) => {
						comes = () => resolve(taken);
					})
				: Promise.resolve(taken);
		},
	};
	const step = async (does: () => unknown) => {
		await act(async () => {
			await does();
		});
		await settle();
		thread.rerender(null);
		composer.rerender(undefined);
	};
	const closes = () => {
		composer.unmount();
		thread.unmount();
	};
	onTestFinished(closes);
	return {
		cancel: () => step(() => composer.result().cancelEdit()),
		cancelReply: () => step(() => composer.result().cancelReply()),
		canSend: () => composer.result().canSend,
		closes,
		edit: (one: Editable) => step(() => composer.result().edit(one)),
		editing: () => composer.result().editing,
		focused: () => focused,
		holds: () => holds.text,
		over: () => composer.result().over,
		reply: (itemId: string) =>
			step(() => composer.result().reply(itemId as TimelineItem["itemId"])),
		/** What the bar over the field says they are replying to. */
		replyingTo: () => composer.result().replyingTo?.text,
		/** The field says so late of words that have left it. */
		saysLate: (words: string, whose: typeof A.itemId) =>
			step(() => composer.result().change(words, whose)),
		send: () => step(() => composer.result().send()),
		/** The correction has come, and with it the words to send. */
		sendGoesOn: () => step(() => comes()),
		/** Send was pressed, and the field still waits for the keyboard's correction. */
		sendWaits: () =>
			step(() => {
				waits = true;
				composer.result().send();
			}),
		type: (next: string) => step(() => put(next)),
	};
}
type Writing = Awaited<ReturnType<typeof writing>>;

/** What a tap on Edit puts in the field now, on River's last message or under it. */
const editNow = async (app: App) => {
	const { state } = (await app.open("river")).result();
	const row = state.phase === "ready" ? state.rows.at(-1) : undefined;
	return (row?.kind === "message" && editOf(row)) as Editable;
};

const given = () =>
	server.given.map(({ replaces, text }) =>
		replaces ? [text, replaces] : text
	);

describe("what someone was writing", () => {
	it("is there when the composer opens again, in that chat only", async () => {
		const app = await openedRiver();
		const first = await writing(app);
		await first.type("Hello Ri");
		first.closes();
		const again = await writing(app);
		expect([again.holds(), again.canSend()]).toEqual(["Hello Ri", true]);
		expect((await app.open("ash")).result().actions.draft().own).toBe("");
	});

	it("is there after the app closed, and after chat was off for a while", async () => {
		await (await writing(await openedRiver())).type("Hello Ri");
		server.live = false;
		await launch(ME);
		server.live = true;
		expect((await writing(await launch(ME))).holds()).toBe("Hello Ri");
	});

	it("goes with its person", async () => {
		const app = await openedRiver();
		await (await writing(app)).type("Hello Ri");
		await app.signedInAs(SOMEONE_ELSE);
		expect((await writing(app)).holds()).toBe("");
	});

	it("is gone from the field and the phone once it is sent", async () => {
		const field = await writing(await openedRiver());
		await field.type("Hello");
		await field.send();
		expect([field.holds(), given()]).toEqual(["", ["Hello"]]);
		expect((await writing(await launch(ME))).holds()).toBe("");
	});
});

it("is still on the phone when the app dies between Send and the outbox", async () => {
	const field = await writing(await openedRiver());
	await field.type("Hello");
	await field.sendWaits();
	expect([field.holds(), field.canSend()]).toEqual(["", false]);
	expect((await writing(await launch(ME))).holds()).toBe("Hello");
});

describe("a message longer than the server takes", () => {
	const FITS = "a".repeat(CHAT_MESSAGE_MAX_CHARS);

	it("stays in the field with Send off, and is said to be too long once", async () => {
		const field = await writing(await openedRiver());
		await field.type(`${FITS}bc`);
		await field.type(`${FITS}bcd`);
		expect([field.canSend(), field.over()]).toEqual([false, 3]);
		await field.send();
		expect([field.holds(), given()]).toEqual([`${FITS}bcd`, []]);
		expect(phone.announce.mock.calls).toEqual([
			["It's 2 characters too long.", { queue: true }],
		]);
	});

	it("can be sent once it is cut to fit", async () => {
		const field = await writing(await openedRiver());
		await field.type(`${FITS}b`);
		await field.type(FITS);
		expect([field.canSend(), field.over()]).toEqual([true, 0]);
		await field.send();
		await pass(0);
		expect(given()).toEqual([FITS]);
	});
});

describe("a blocked message being edited", () => {
	/** Someone who had written `own` when they tapped Edit on "Call me". */
	const editing = async (own = "Hello"): Promise<Writing> => {
		const field = await writing(await openedRiver());
		await field.type(own);
		await field.edit(A);
		return field;
	};

	it("has the field to itself, and their own words come back once it is sent", async () => {
		const field = await editing();
		expect([field.holds(), field.editing()]).toEqual(["Call me", true]);
		await field.type("Talk to me");
		await field.send();
		expect(given()).toEqual([["Talk to me", "a"]]);
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
	});

	it("leaves their own words alone, whatever is cut, pasted or broken into lines", async () => {
		const field = await editing("Hello\nRiver");
		for (const text of [
			"Call me\n",
			"Call me",
			"",
			"Mine\nalso mine\nand this",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one change after another.
			await field.type(text);
		}
		await field.edit(B);
		expect(field.holds()).toBe("Find me");
		await field.cancel();
		expect(field.holds()).toBe("Hello\nRiver");
		await field.edit(A);
		expect(field.holds()).toBe("Mine\nalso mine\nand this");
	});

	it("is given up with a tap, and starts from the message the next time", async () => {
		const field = await editing();
		await field.type("Talk to me");
		await field.cancel();
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
		await field.edit(A);
		expect(field.holds()).toBe("Call me");
	});

	it("starts from the message again when its field was emptied, and not when it wasn't", async () => {
		const field = await editing();
		await field.type("Call");
		await field.edit(A);
		expect(field.holds()).toBe("Call");
		await field.type("");
		await field.edit(A);
		expect(field.holds()).toBe("Call me");
	});

	it("is still being edited after the app closed, with their own words behind it", async () => {
		await (await editing()).type("Talk to me");
		const field = await writing(await launch(ME));
		expect([field.holds(), field.editing()]).toEqual(["Talk to me", true]);
		await field.send();
		expect(given()).toEqual([["Talk to me", "a"]]);
		expect(field.holds()).toBe("Hello");
	});

	it("keeps its new words on the phone when the app dies between Send and the outbox", async () => {
		const field = await editing();
		await field.type("Talk to me");
		await field.sendWaits();
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
		const again = await writing(await launch(ME));
		expect([again.holds(), again.editing()]).toEqual(["Hello", false]);
		await again.edit(A);
		expect(again.holds()).toBe("Talk to me");
	});

	it("doesn't light Send for what the field says late of it", async () => {
		const field = await editing("");
		await field.send();
		expect(field.canSend()).toBe(false);
		await field.saysLate("Call me now", A.itemId);
		expect(field.canSend()).toBe(false);
	});

	it("is over once sent, whatever the field says late of it", async () => {
		const field = await editing();
		await field.send();
		await field.saysLate("Call me now", A.itemId);
		await field.edit(A);
		expect(field.holds()).toBe("Call me");
	});

	it("shows once while it waits: in its new words, not as blocked too", async () => {
		const river = server.chats.river as Chat;
		const blocked = message(3, true, "Call me");
		river.items = [
			{ ...blocked, blocked: { reason: "contact_details", text: "No." } },
			...river.items,
		];
		const app = await openedRiver();
		server.online = false;
		await app.update();
		const field = await writing(app);
		await field.edit(await editNow(app));
		await field.type("Talk to me");
		await field.send();
		expect((await textsIn(app, "river")).slice(-2)).toEqual([
			"Now is good.",
			"Talk to me",
		]);
	});

	it("doesn't take their own words along on the second tap of a double tap", async () => {
		const field = await editing();
		await field.send();
		await field.send();
		expect(given()).toEqual([["Call me", "a"]]);
		await pass(500);
		await field.send();
		expect(given()).toEqual([["Call me", "a"], "Hello"]);
	});
});

describe("a message they have being edited", () => {
	const THEIRS = {
		itemId: "item-9" as TimelineItem["itemId"],
		text: "See you at ten",
		theyHaveIt: true as const,
	};
	const editing = async (own = "Hello") => {
		const river = server.chats.river as Chat;
		river.items = [message(9, true, THEIRS.text), ...river.items];
		const app = await openedRiver();
		const field = await writing(app);
		await field.type(own);
		await field.edit(THEIRS);
		return { app, field };
	};

	it("changes it, and isn't another message; their own words come back", async () => {
		const { field } = await editing();
		expect([field.holds(), field.editing()]).toEqual([THEIRS.text, true]);
		await field.type("See you at nine");
		await field.send();
		expect(given()).toEqual([]);
		expect(server.changed).toEqual([
			{ itemId: "item-9", text: "See you at nine" },
		]);
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
	});

	it("is still a change to it after the app closed", async () => {
		const { field } = await editing();
		await field.type("See you at nine");
		const again = await writing(await launch(ME));
		expect([again.holds(), again.editing()]).toEqual(["See you at nine", true]);
		await again.send();
		expect(given()).toEqual([]);
		expect(server.changed).toHaveLength(1);
	});

	it("stays in the field without a connection: Send only says what it needs", async () => {
		const { app, field } = await editing();
		server.online = false;
		await app.update();
		await field.type("See you at nine");
		await field.send();
		expect([field.holds(), field.editing()]).toEqual(["See you at nine", true]);
		expect(server.changed).toEqual([]);
	});

	it("keeps its words when the server says no, through a closed app, until they are given up", async () => {
		server.refuseEdit = () => {
			throw new ConvexError({ code: "edit_too_late" });
		};
		const { app, field } = await editing();
		await field.type("See you at nine");
		await field.send();
		const unsent = async (now: App) => {
			const thread = await now.open("river");
			const { state } = thread.result();
			const row = state.phase === "ready" ? state.rows.at(-1) : undefined;
			return row?.kind === "message"
				? { says: row.text, unsent: row.unsentEdit, waits: row.onItsWay }
				: undefined;
		};
		const refused = {
			says: THEIRS.text,
			unsent: {
				reason: "A message can only be edited for 15 minutes.",
				text: "See you at nine",
			},
			waits: undefined,
		};
		expect(await unsent(app)).toEqual(refused);
		const again = await launch(ME);
		expect(await unsent(again)).toEqual(refused);
		const thread = await again.open("river");
		await act(async () => thread.result().actions.discardEdit(THEIRS.itemId));
		expect((await unsent(again))?.unsent).toBeUndefined();
	});

	it.each([
		["refused", () => Promise.reject(new ConvexError({ code: "blocked" }))],
		["still being sent", () => new Promise(() => undefined)],
	])(
		"is a draft of theirs when it is edited again while it is %s, and then given up",
		async (_, answers) => {
			const { app, field } = await editing("");
			phone.edit.mockImplementation(answers);
			await field.type("See you at nine");
			await field.send();
			await pass(500);
			await field.edit(await editNow(app));
			expect(field.holds()).toBe("See you at nine");
			const thread = await app.open("river");
			await act(async () => thread.result().actions.discardEdit(THEIRS.itemId));
			await settle();
			const draft = () => thread.result().actions.draft();
			expect(draft().sentEdits).toEqual({});

			// It is nowhere else now: a sign-out warns of it, and an ended chat gives it back.
			expect((await app.onlyHere()).otherWords).toBe(true);
			expect(unsentWords(draft())).toBe("See you at nine");
			await field.reply("item-1");
			await field.edit(await editNow(app));
			expect(field.holds()).toBe("See you at nine");
			// Sent, it changes the message they have, and is no new one.
			phone.edit.mockClear();
			await field.send();
			expect([phone.edit.mock.calls.length, given()]).toEqual([1, []]);
		}
	);

	it("isn't a draft of theirs when they only tapped Edit", async () => {
		const { app, field } = await editing("");
		await field.edit(await editNow(app));
		expect((await app.onlyHere()).otherWords).toBe(false);
	});

	describe("that the server refused", () => {
		type EditId = NonNullable<TimelineItem["edit"]>["editId"];
		const river = () => server.chats.river as Chat;
		/** The server's own, on its way or blocked: from this phone, or from their other one. */
		const serverHas = (editId: string, text: string) => {
			const blocked = { reason: "threat" as const, text: "No." };
			const others = river().items.filter(
				({ itemId }) => itemId !== THEIRS.itemId
			);
			river().items = [
				{
					...message(9, true, THEIRS.text),
					edit: { blocked, editId: editId as EditId, text },
				},
				...others,
			];
		};
		const sends = async (app: App, text: string) => {
			const field = await writing(app);
			await field.edit({ ...THEIRS, text: "First" });
			await field.type(text);
			await field.send();
		};
		/** The thread, with what it says wasn't sent and what Discard drops on the server. */
		const reading = async (app: App) => {
			const thread = await app.open("river");
			return {
				discards: async () => {
					await act(async () =>
						thread.result().actions.discardEdit(THEIRS.itemId)
					);
					await settle();
					thread.rerender(null);
				},
				dropped: () =>
					phone.acted.flatMap(({ args, name }) =>
						name === "dropEdit" ? [args] : []
					),
				rerender: () => thread.rerender(null),
				unsent: () => {
					const { state } = thread.result();
					const row = state.phase === "ready" ? state.rows.at(-1) : undefined;
					return row?.kind === "message" ? row.unsentEdit?.text : undefined;
				},
			};
		};
		beforeEach(() => {
			server.refuseEdit = () => {
				throw new ConvexError({ code: "edit_too_late" });
			};
		});

		it("is given up with the one before it that was blocked, which would show again", async () => {
			serverHas("x", "First");
			const app = await openedRiver();
			await sends(app, "Second");
			const { discards, dropped, rerender, unsent } = await reading(app);
			expect(unsent()).toBe("Second");

			// Only one of the two could go now, and the other would take its place.
			server.online = false;
			rerender();
			await discards();
			expect([unsent(), dropped()]).toEqual(["Second", []]);

			server.online = true;
			rerender();
			await discards();
			expect(dropped()).toEqual([
				{
					clerkUserId: ME,
					conversationId: "river",
					editId: "x",
					itemId: THEIRS.itemId,
				},
			]);
			expect(
				(await app.open("river")).result().actions.draft().sentEdits
			).toEqual(undefined);
		});

		it("is given up without the one from their other phone that it hid, which shows then", async () => {
			serverHas("x", "First");
			const app = await openedRiver();
			await sends(app, "Second");
			serverHas("z", "From my other phone");
			const { discards, dropped, unsent } = await reading(app);
			expect(unsent()).toBe("Second");
			await discards();
			expect([unsent(), dropped()]).toEqual(["From my other phone", []]);
		});

		it("still hid that one when they sent theirs again", async () => {
			const app = await openedRiver();
			await sends(app, "Second");
			serverHas("z", "From my other phone");
			await sends(app, "Third");
			const { discards, dropped, unsent } = await reading(app);
			expect(unsent()).toBe("Third");
			await discards();
			expect([unsent(), dropped()]).toEqual(["From my other phone", []]);

			// They have seen it now, so this one is theirs to give up.
			await discards();
			expect(dropped()).toMatchObject([{ editId: "z" }]);
		});
	});

	it("is kept when the server refuses it, though it took the same words before", async () => {
		const { app, field } = await editing();
		const answers: Array<{ no: (why: Error) => void; yes: () => void }> = [];
		phone.edit.mockImplementation(
			() =>
				new Promise((resolve, reject) => {
					answers.push({ no: reject, yes: () => resolve(null) });
				})
		);
		const changes = async (text: string) => {
			await field.edit(THEIRS);
			await field.type(text);
			await field.send();
			// Or the next Send is taken for a second tap on this one.
			await pass(500);
		};
		await changes("At nine");
		await changes("At eight");
		await changes("At nine");
		expect(answers).toHaveLength(3);
		const [first, second, third] = answers;
		await act(async () => first?.yes());
		await act(async () => second?.yes());
		await act(async () =>
			third?.no(new ConvexError({ code: "edit_too_late" }))
		);
		await settle();
		expect(
			(await app.open("river")).result().actions.draft().sentEdits
		).toMatchObject({
			[THEIRS.itemId]: {
				refusal: { reason: "edit_too_late" },
				text: "At nine",
			},
		});
	});

	it("is in its author's thread with a clock until the server has answered, and not sent if the app closes first", async () => {
		const { app, field } = await editing();
		phone.edit.mockReturnValue(new Promise(() => undefined));
		await field.type("See you at nine");
		await field.send();
		expect(await textsIn(app, "river")).toContain("See you at nine");
		const again = await launch(ME);
		expect(await textsIn(again, "river")).toContain(THEIRS.text);
		const field2 = await writing(again);
		await field2.edit({ ...THEIRS, text: "See you at nine" });
		expect(field2.holds()).toBe("See you at nine");
	});

	it("doesn't say they are typing as words go in and out of the field by themselves", async () => {
		const { field } = await editing();
		const told = () => phone.acted.filter(({ name }) => name === "set").length;
		const before = told();
		await pass(5000);
		await field.cancel();
		await pass(5000);
		await field.edit(THEIRS);
		await pass(5000);
		await field.send();
		expect([field.holds(), told()]).toEqual(["Hello", before]);
		await pass(5000);
		await field.type("Hello River");
		expect(told()).toBe(before + 1);
	});

	it("gives the field back once the message is deleted, here or on another phone", async () => {
		const { app, field } = await editing();
		const river = server.chats.river as Chat;
		river.items = river.items.map((item) =>
			item.itemId === THEIRS.itemId
				? { ...item, parts: [], removed: "deleted" as const }
				: item
		);
		await app.update();
		await field.type(field.holds());
		expect([field.holds(), field.editing()]).toEqual(["Hello", false]);
	});
});

describe("the strip over the field", () => {
	// The list can't follow both at once: it only made room for the strip.
	it.each(["edit", "reply"] as const)(
		"is there before the keyboard comes up, for %s",
		async (does) => {
			const field = await writing(await openedRiver());
			await (does === "edit" ? field.edit(A) : field.reply("item-1"));
			expect(field.focused()).toBe(false);
			await pass(100);
			expect(field.focused()).toBe(true);
		}
	);
});

describe("a reply", () => {
	const quoted = () => server.given.map(({ quoteOf, text }) => [text, quoteOf]);
	/** River said "Hi." first, then "Now is good.". */
	const FIRST = "item-1";

	it("goes with the message they send next, and only that one", async () => {
		const field = await writing(await openedRiver());
		await field.reply(FIRST);
		expect(field.replyingTo()).toBe("Hi.");
		await field.type("Hey");
		await field.send();
		expect(field.replyingTo()).toBeUndefined();
		await field.type("Still there?");
		await field.send();
		expect(quoted()).toEqual([
			["Hey", FIRST],
			["Still there?", undefined],
		]);
	});

	it("is the one they had chosen as they sent, whatever they choose while it leaves", async () => {
		const field = await writing(await openedRiver());
		await field.reply(FIRST);
		await field.type("Hey");
		await field.sendWaits();
		await field.reply("item-2");
		await field.sendGoesOn();
		expect(quoted()).toEqual([["Hey", FIRST]]);
		expect(field.replyingTo()).toBe("Now is good.");
	});

	it("can be given up, with what they wrote left in the field", async () => {
		const field = await writing(await openedRiver());
		await field.type("Hey");
		await field.reply(FIRST);
		await field.cancelReply();
		expect([field.replyingTo(), field.holds()]).toEqual([undefined, "Hey"]);
		await field.send();
		expect(quoted()).toEqual([["Hey", undefined]]);
	});

	it("is still chosen once the app has closed, with nothing written yet", async () => {
		await (await writing(await openedRiver())).reply(FIRST);
		const field = await writing(await launch(ME));
		expect(field.replyingTo()).toBe("Hi.");
	});

	it("waits in the outbox with its quote, through a closed app", async () => {
		const app = await openedRiver();
		server.online = false;
		const field = await writing(app);
		await field.reply(FIRST);
		await field.type("Hey");
		await field.send();
		server.online = true;
		// Convex's client went with the app, and what it held.
		server.waiting = [];
		await launch(ME);
		expect(quoted()).toEqual([["Hey", FIRST]]);
	});

	it("goes without its quote when the server says that one isn't there", async () => {
		server.refuse = ({ quoteOf }) => {
			if (quoteOf) {
				throw new ConvexError({ code: "quote_unavailable" });
			}
		};
		const app = await openedRiver();
		const field = await writing(app);
		await field.reply(FIRST);
		await field.type("Hey");
		await field.send();
		await pass(0);
		expect(quoted()).toEqual([
			["Hey", FIRST],
			["Hey", undefined],
		]);
		expect(await textsIn(app, "river")).toContain("Hey");
	});

	it("waits behind an edit, whose message keeps its own quote", async () => {
		const field = await writing(await openedRiver());
		await field.reply(FIRST);
		await field.type("Mine");
		await field.edit(A);
		expect(field.replyingTo()).toBeUndefined();
		await field.send();
		expect([field.replyingTo(), field.holds()]).toEqual(["Hi.", "Mine"]);
		expect(quoted()).toEqual([[A.text, undefined]]);
		await field.edit(B);
		await field.reply("item-2");
		expect([field.replyingTo(), field.holds()]).toEqual([
			"Now is good.",
			"Mine",
		]);
	});
});
