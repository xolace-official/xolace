import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import type { InboxRow } from "../chat-model";
import {
	ACCEPTED,
	at,
	CHECKED,
	INBOX,
	message,
	NOW,
	UNSENT_HERE,
	unsentMessage,
	XOLACE_THREAD,
	xolaceRow,
} from "../dev/fixtures";
import {
	belowFold,
	type ChatListInput,
	chatListState,
	listShown,
	spokenRow,
	spokenXolace,
	xolaceShown,
} from "./list-model";

const LIVE = { live: true };
const [RIVER] = INBOX as [(typeof INBOX)[number]];
const CHAT = RIVER.conversationId;
const [CHECKING, BLOCKED] = CHECKED;

type Row = Partial<InboxRow>;

function rowsOf(inbox: Row[], around: Partial<ChatListInput> = {}) {
	const state = chatListState({
		inbox: inbox.map((row) => ({ ...RIVER, ...row })),
		now: NOW,
		status: LIVE,
		...around,
	});
	return state.phase === "ready" ? state.rows : [];
}
const theirsSaid = (text: string) => message(4, false, text);
const rowOf = (row: Row, around?: Partial<ChatListInput>) => {
	const [shown] = rowsOf([row], around);
	if (!shown) {
		throw new Error("no row");
	}
	return shown;
};
const chat = (id: string, row: Row = {}): Row => ({
	...row,
	conversationId: id as Id<"chat_conversations">,
});

it("says why a chat from the old chat has nothing in it yet, on its row and in its peek", () => {
	const row = rowOf({ lastItem: null, lastItemAt: at(3, 9) });
	expect(row.preview).toEqual({
		at: at(3, 9),
		kind: "event",
		text: "Earlier messages aren't available",
	});
	expect(row.said).toEqual({
		by: null,
		text: "Earlier messages aren't available",
	});
	expect(spokenRow(row)).toContain("Earlier messages aren't available");
});

const theirs = message(4, false, "Now is good.");
const outbox = (...messages: ReturnType<typeof unsentMessage>[]) => ({
	unsent: {
		...UNSENT_HERE,
		outbox: new Map(messages.map((one) => [one.clientId, one])),
	},
});
const onItsWay = unsentMessage({ text: "On my way", writtenAt: at(0, 21, 20) });
const notSent = unsentMessage({
	place: theirs.createdAt + 1,
	refusal: { reason: "ended" },
});

describe("while Chat v1 isn't live", () => {
	it("holds, whatever else has arrived", () => {
		for (const inbox of [undefined, INBOX]) {
			expect(
				chatListState({ inbox, now: NOW, status: { live: false } }).phase
			).toBe("holding");
		}
	});
});

describe("what a row says", () => {
	const mine = message(4, true, "Hi River,\nis now okay?");

	it.each([
		["theirs", theirs, { kind: "message", text: "Now is good." }],
		[
			"your own, not read",
			mine,
			{ kind: "message", receipt: "sent", text: "You: Hi River, is now okay?" },
		],
		[
			"your own, being checked",
			CHECKING,
			{ kind: "waiting", text: "You: Could we carry on here instead?" },
		],
		["your own, blocked", BLOCKED, { kind: "notSent", text: "Not sent" }],
		[
			"an event",
			ACCEPTED,
			{ kind: "event", text: "River accepted the request" },
		],
		[
			"one they deleted",
			{ ...theirs, parts: [], removed: "deleted" as const },
			{ kind: "deleted", text: "This message was deleted" },
		],
		[
			"one you deleted",
			{ ...mine, parts: [], removed: "deleted" as const },
			{ kind: "deleted", text: "You deleted a message" },
		],
		[
			"one Xolace removed",
			{ ...mine, parts: [], removed: "hidden" as const },
			{ kind: "hidden", text: "Removed by Xolace" },
		],
	])("after %s", (_, lastItem, preview) => {
		const { at: _at, ...shown } = rowOf({ lastItem }).preview;
		expect(shown).toEqual(preview);
	});

	it("marks your own as read once it is", () => {
		const { preview } = rowOf({ lastItem: mine, lastItemRead: true });
		expect(preview.receipt).toBe("read");
	});

	it("puts what this phone has yet to send over what the server has", () => {
		expect(rowOf({ lastItem: theirs }, outbox(onItsWay)).preview).toMatchObject(
			{
				kind: "waiting",
				text: "You: On my way",
			}
		);
		expect(rowOf({ lastItem: theirs }, outbox(notSent)).preview).toMatchObject({
			kind: "notSent",
			text: "Not sent",
		});
	});

	it("says no more of a refused message once something came after it", () => {
		const later = message(9, false, "Still there?", at(0, 21, 25));
		expect(rowOf({ lastItem: later }, outbox(notSent)).preview.text).toBe(
			"Still there?"
		);
	});

	it("keeps a refused message when the chat rests or ends after it, until a later one", () => {
		const ended = {
			...ACCEPTED,
			createdAt: at(0, 21, 28),
			event: { kind: "ended" as const },
		};
		const row = { lastItem: ended, status: "closed" as const };
		const before = { ...row, lastMessageAt: theirs.createdAt };
		expect(rowOf(before, outbox(notSent))).toMatchObject({
			preview: { kind: "notSent", text: "Not sent" },
			said: { fate: "notSent" },
			status: "Ended",
		});
		const after = { ...row, lastMessageAt: at(0, 21, 25) };
		expect(rowOf(after, outbox(notSent)).preview.text).toBe(
			"This chat has ended"
		);
	});

	it("shows no draft once the chat has ended, but does while it rests", () => {
		const unsent = {
			...UNSENT_HERE,
			drafts: new Map([[CHAT, { edits: {}, own: "I was" }]]),
		};
		const kindIn = (status: InboxRow["status"]) =>
			rowOf({ lastItem: theirs, status }, { unsent }).preview.kind;
		expect(kindIn("closed")).toBe("message");
		expect(kindIn("resting")).toBe("draft");
	});

	it("doesn't show one the server has as still waiting", () => {
		const lastItem = { ...mine, clientId: onItsWay.clientId };
		expect(rowOf({ lastItem }, outbox(onItsWay)).preview.kind).toBe("message");
	});

	it("shows a draft over the last message, and typing over the draft", () => {
		const unsent = {
			...UNSENT_HERE,
			drafts: new Map([[CHAT, { edits: {}, own: " I was going " }]]),
		};
		expect(rowOf({ lastItem: mine }, { unsent }).preview).toEqual({
			at: mine.createdAt,
			kind: "draft",
			text: "Draft: I was going",
		});
		const typing = new Set([CHAT]);
		expect(rowOf({ lastItem: mine }, { typing, unsent }).preview).toEqual({
			at: mine.createdAt,
			kind: "typing",
			text: "typing…",
		});
	});

	it.each([
		["today", at(0, 9, 5), "9:05"],
		["yesterday", at(1, 23, 59), "Yesterday"],
		["this week", at(6, 12), "Friday"],
		["before that", at(7, 12), "17"],
	])("tells when it was: %s", (_, createdAt, time) => {
		const lastItem = message(4, false, "Hi", createdAt);
		expect(rowOf({ lastItem }).time).toContain(time);
	});
});

describe("the peek", () => {
	it.each([
		["theirs, whole", theirsSaid("One.\nTwo."), "them", "One.\nTwo."],
		["your own", message(4, true, "Hi River"), "you", "Hi River"],
		["an event", ACCEPTED, null, "River accepted the request"],
	])("shows the last message on its side: %s", (_, lastItem, by, text) => {
		expect(rowOf({ lastItem }).said).toEqual({ by, text });
	});

	it.each([
		["refused by the server", theirs, outbox(notSent), "notSent"],
		["blocked", BLOCKED, {}, "notSent"],
		["on its way", theirs, outbox(onItsWay), "waiting"],
		["being checked", CHECKING, {}, "waiting"],
		["sent", message(4, true, "Hi River"), {}, undefined],
	])("says what became of your own: %s", (_, lastItem, around, fate) => {
		const { said } = rowOf({ lastItem }, around);
		expect(said.by).toBe("you");
		expect(said.fate).toBe(fate);
	});

	it("shows what was said, not that they are typing", () => {
		const typing = new Set([CHAT]);
		expect(rowOf({}, { typing }).said.by).toBe("them");
	});
});

describe("unread and muted", () => {
	it.each([
		[{ markedUnread: false, unread: 0 }, undefined],
		[
			{ markedUnread: false, unread: 1 },
			{ count: "1", spoken: "1 unread message" },
		],
		[
			{ markedUnread: true, unread: 12 },
			{ count: "12", spoken: "12 unread messages" },
		],
		// The server counts no further than 100.
		[
			{ markedUnread: false, unread: 100 },
			{ count: "99+", spoken: "More than 99 unread messages" },
		],
		// They marked it themself, or it ended with something unread: a dot, with no count.
		[{ markedUnread: true, unread: 0 }, { spoken: "Unread" }],
	])("shows %o as unread, and says so", (row, unread) => {
		expect(rowOf(row).unread).toEqual(unread);
	});

	it.each([
		["until they turn it back on", {}, true],
		["for now", { until: NOW.getTime() + 1 }, true],
		["until a time that has passed", { until: NOW.getTime() }, false],
		["never", undefined, false],
	])("muted %s", (_, mute, muted) => {
		expect(rowOf({ mute }).muted).toBe(muted);
	});

	it("isn't unread once this phone has read theirs, though your own came last", () => {
		const last = { itemId: message(3, false, "Now?").itemId, ordinal: 3 };
		const row = {
			lastItem: message(4, true, "Now is good."),
			readThrough: last,
			unread: 2,
		};
		const readTo = (ordinal: number) => ({
			unsent: {
				...UNSENT_HERE,
				reads: new Map([
					[CHAT, { ...last, conversationId: CHAT, ordinal, queued: true }],
				]),
			},
		});
		expect(rowOf(row, readTo(2)).unread?.count).toBe("2");
		expect(rowOf(row, readTo(3)).unread).toBeUndefined();
	});

	it("tells a screen reader all that the row shows", () => {
		const row = rowOf({ mute: {}, status: "resting", unread: 2 });
		expect(spokenRow(row)).toBe(
			`River. Resting. Muted. 2 unread messages. Now is good. What's on your mind tonight?. ${row.time}`
		);
	});
});

describe("the order", () => {
	it("goes by what was last let through, not by when it was written", () => {
		const heldLong = chat("held", {
			lastItem: message(4, false, "Held", at(0, 9)),
			lastItemAt: at(0, 21),
		});
		const between = chat("between", {
			lastItem: message(4, false, "Between", at(0, 20)),
			lastItemAt: at(0, 20),
		});
		expect(rowsOf([between, heldLong]).map(({ id }) => id)).toEqual([
			"held",
			"between",
		]);
	});

	it("leaves the archived as the server has them: the last archived first", () => {
		const newer = chat("newer", { lastItemAt: at(0, 21) });
		const archived = rowsOf([chat("older"), newer], { archived: true });
		expect(archived.map(({ id }) => id)).toEqual(["older", "newer"]);
	});

	it("brings up a chat as they send in it, before the server has it", () => {
		const other = chat("other", { lastItemAt: at(0, 21) });
		const waiting = unsentMessage({ writtenAt: at(0, 21, 20) });
		const unsent = {
			...UNSENT_HERE,
			outbox: new Map([[waiting.clientId, waiting]]),
		};
		expect(rowsOf([other, {}]).map(({ id }) => id)).toEqual(["other", CHAT]);
		expect(rowsOf([other, {}], { unsent }).map(({ id }) => id)).toEqual([
			CHAT,
			"other",
		]);
	});
});

describe("finding a chat", () => {
	const named = (id: string, nameShown: string, unread = 0) =>
		chat(id, { counterpart: { nameShown }, unread });
	const rows = rowsOf([
		named("zoe", "Zoë Ångström"),
		named("camper", "Camper 7KQ2", 1),
		chat("words", { lastItem: message(4, false, "zoe said hi") }),
	]);
	const found = (query: string, filter: "all" | "unread" = "all") =>
		listShown(rows, filter, query).map(({ id }) => id);

	it.each([
		["zoe", ["zoe"]],
		[" ANGS ", ["zoe"]],
		["ZOË", ["zoe"]],
		["7kq", ["camper"]],
		["nobody", []],
	])("%j goes by the name, whatever its case and accents", (query, ids) => {
		expect(found(query)).toEqual(ids);
	});

	it("shows no chat among the requests, but searches them all", () => {
		expect(listShown(rows, "requests", "")).toEqual([]);
		expect(listShown(rows, "requests", "zoe")).toHaveLength(1);
	});

	it("shows only the unread, but searches them all", () => {
		expect(found("", "unread")).toEqual(["camper"]);
		expect(found("zoe", "unread")).toEqual(["zoe"]);
	});
});

describe("the pill", () => {
	it("counts the unread chats further down, but not the muted", () => {
		const rows = rowsOf([
			chat("a", { unread: 1 }),
			chat("b"),
			chat("c", { mute: {}, unread: 4 }),
			chat("d", { unread: 7 }),
			chat("e", { markedUnread: true }),
		]);
		expect(belowFold(rows, ["a"])).toEqual({ count: 2, first: 3 });
		expect(belowFold(rows, ["a", "b", "c", "d"])).toEqual({
			count: 1,
			first: 4,
		});
		// The tab bar covers the last row on screen, unless the list ends there.
		expect(belowFold(rows, ["c", "d"], 1)).toEqual({ count: 2, first: 3 });
		expect(belowFold(rows, ["d", "e"], 1)).toEqual({ count: 0, first: -1 });
	});

	it("counts none on screen when the last chat there moves to the top", () => {
		// The list says who is on screen only when that changes, so the order is from before.
		const seen = ["a", "b"];
		const both = [chat("b", { unread: 1 }), chat("a", { unread: 1 })];
		expect(belowFold(rowsOf(both), seen, 1).count).toBe(0);
		const more = [...both, chat("c", { unread: 1 })];
		expect(belowFold(rowsOf(more), seen)).toEqual({ count: 1, first: 2 });
	});
});

describe("the row for what Xolace tells everyone", () => {
	const xolaceIn = (row: InboxRow, around: Partial<ChatListInput> = {}) => {
		const state = chatListState({
			inbox: [row, RIVER],
			now: NOW,
			status: LIVE,
			...around,
		});
		const shown = state.phase === "ready" ? state.xolace : undefined;
		if (!shown) {
			throw new Error("no row");
		}
		return shown;
	};
	const TITLED = {
		...message(2, false, "Write one\ntonight", at(0, 9, 5)),
		title: "Letters are here",
	};
	const read = xolaceIn(xolaceRow(TITLED));
	const unread = xolaceIn(xolaceRow(TITLED, 2));

	it("is in All, in Unread while something is, and never among the requests", () => {
		expect(xolaceShown(read, "all", "")).toBe(read);
		expect(xolaceShown(read, "unread", "")).toBeUndefined();
		expect(xolaceShown(unread, "unread", "")).toBe(unread);
		expect(xolaceShown(unread, "requests", "")).toBeUndefined();
		expect(xolaceShown(undefined, "all", "")).toBeUndefined();
	});

	it("is found by its name, whatever the filter", () => {
		expect(xolaceShown(read, "unread", " xoL")).toBe(read);
		expect(xolaceShown(read, "all", "river")).toBeUndefined();
	});

	it("says its text on one line, and when it came", () => {
		expect(read).toMatchObject({
			text: "Write one tonight",
			time: expect.stringContaining("05"),
			title: "Letters are here",
		});
	});

	it("is spoken with its seal, and what is unread", () => {
		const { time } = read;
		expect(spokenXolace(unread)).toBe(
			`Xolace, verified, 2 unread. Letters are here. Write one tonight. ${time}`
		);
		expect(spokenXolace(read)).toBe(
			`Xolace, verified. Letters are here. Write one tonight. ${time}`
		);
		expect(spokenXolace(xolaceIn(xolaceRow(TITLED, 100)))).toContain(
			"Xolace, verified, 99+ unread."
		);
	});

	it("is read once this phone knows it was, before the server does", () => {
		const point = {
			conversationId: XOLACE_THREAD.conversationId,
			itemId: TITLED.itemId,
			ordinal: 2,
			queued: true,
		};
		const reads = new Map([[point.conversationId, point]]);
		expect(
			xolaceIn(xolaceRow(TITLED, 2), {
				unsent: { ...UNSENT_HERE, reads: reads as never },
			}).unread
		).toBeUndefined();
	});
});
