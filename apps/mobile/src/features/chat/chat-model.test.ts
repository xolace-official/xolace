import {
	COUNTRY_RESOURCES,
	type Resource,
} from "@xolace/backend/convex/lib/crisisResources";
import { describe, expect, it } from "vitest";
import { chatListState, threadState } from "./chat-model";
import {
	ACCEPTED,
	at,
	CHECKED,
	card,
	IN_CRISIS,
	INBOX,
	MESSAGES,
	message,
	NOW,
	THREAD,
} from "./dev/fixtures";
import type { TimelineItem } from "./item-text";
import type { TimelineRow } from "./thread/timeline/rows";

const LIVE = { live: true };

function rowsOf(items: TimelineItem[]): TimelineRow[] {
	const state = threadState(LIVE, THREAD, items, [], NOW);
	return state.phase === "ready" ? state.rows : [];
}

const messagesOf = (rows: TimelineRow[]) =>
	rows.filter((row) => row.kind === "message");

describe("while Chat v1 isn't live", () => {
	it("holds, whatever else has arrived", () => {
		const off = { live: false };
		expect(chatListState(off, undefined).phase).toBe("holding");
		expect(chatListState(off, INBOX).phase).toBe("holding");
		expect(threadState(off, THREAD, MESSAGES, [], NOW).phase).toBe("holding");
	});
});

describe("the list", () => {
	it("previews who said the last thing, or what happened", () => {
		const [theirs, ...others] = INBOX;
		const mine = MESSAGES.find((item) => item.mine);
		const state = chatListState(LIVE, [
			{ ...theirs, lastItem: ACCEPTED },
			{ ...theirs, lastItem: mine ?? null },
			...others,
		]);
		expect(state).toMatchObject({
			phase: "ready",
			rows: [
				{ name: "River", preview: "River accepted the request" },
				{ name: "River", preview: "You: Hi River, is now okay?" },
			],
		});
	});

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
		[
			{ markedUnread: false, unread: 99 },
			{ count: "99", spoken: "99 unread messages" },
		],
		// The server counts no further than 100.
		[
			{ markedUnread: false, unread: 100 },
			{ count: "99+", spoken: "More than 99 unread messages" },
		],
		// They marked it themself, or it ended with something unread: a dot, with no count.
		[{ markedUnread: true, unread: 0 }, { spoken: "Unread" }],
	])("shows %o as unread, and says so", (row, unread) => {
		const [river] = INBOX;
		const state = chatListState(LIVE, [{ ...river, ...row }] as typeof INBOX);
		const [shown] = state.phase === "ready" ? state.rows : [];
		expect(shown?.unread).toEqual(unread);
	});
});

describe("read receipts", () => {
	const mine = [2, 3, 4].map((seq) => message(seq, true, `m${seq}`));
	/** The ticks under each message of mine, oldest first, once they have read this far. */
	const ticks = (items: TimelineItem[], theirReadOrdinal?: number) => {
		const thread = { ...THREAD, theirReadOrdinal };
		const state = threadState(LIVE, thread, [...items].reverse(), [], NOW);
		return state.phase === "ready"
			? messagesOf(state.rows).map((row) => row.receipt)
			: [];
	};

	it.each([
		[
			"nothing read, or receipts off",
			undefined,
			[undefined, undefined, "sent"],
		],
		["some read", 2, ["read", undefined, "sent"]],
		["all read", 4, [undefined, undefined, "read"]],
	])("%s: one tick at most of each kind", (_, read, shown) => {
		expect(ticks(mine, read)).toEqual(shown);
	});

	it("goes by the order they were let through, not written", () => {
		const [first, second] = [
			{ ...message(2, true, "held for longer"), ordinal: 3 },
			{ ...message(3, true, "let through first"), ordinal: 2 },
		];
		expect(ticks([first, second], 2)).toEqual(["sent", "read"]);
		expect(ticks([first, second], 3)).toEqual([undefined, "read"]);
	});

	it("gives none to theirs, nor to yours that they don't have", () => {
		const [checking, blocked] = CHECKED;
		expect(
			ticks(
				[message(3, false, "theirs"), blocked, checking] as TimelineItem[],
				9
			)
		).toEqual([undefined, undefined, undefined]);
	});

	it.each([
		["your own, read", { lastItemRead: true, mine: true }, "read"],
		["your own, not read", { mine: true }, "sent"],
		[
			"your own, still being checked",
			{ mine: true, ordinal: undefined },
			undefined,
		],
		["theirs", { mine: false }, undefined],
	])("in the list, under a last message that is %s", (_, fields, receipt) => {
		const { lastItemRead = false, ...item } = {
			lastItemRead: false,
			...fields,
		};
		const row = {
			...INBOX[0],
			lastItem: { ...message(4, true, "Hi"), ...item },
			lastItemRead,
		};
		const state = chatListState(LIVE, [row] as typeof INBOX);
		expect(state.phase === "ready" && state.rows[0]?.receipt).toBe(receipt);
	});
});

describe("the thread", () => {
	it("tells a conversation that isn't theirs from one still loading", () => {
		expect(threadState(LIVE, undefined, undefined, [], NOW).phase).toBe(
			"loading"
		);
		expect(threadState(LIVE, null, undefined, [], NOW).phase).toBe("gone");
	});

	it("shows an item this build doesn't know as its fallback text", () => {
		const later = {
			...ACCEPTED,
			event: { kind: "rested" as const },
			fallbackText: "This chat is resting",
		};
		expect(rowsOf([later]).at(-1)).toMatchObject({
			kind: "note",
			text: "This chat is resting",
		});
	});

	it("puts a private card after the message it is about, with the lines to call or text", () => {
		const rows = rowsOf(IN_CRISIS);
		expect(
			rows.slice(-3).map((row) => ("text" in row ? row.text : row.kind))
		).toEqual([
			"I don't think I can do tonight.",
			"crisis_resources",
			"I'm here with you.",
		]);
		expect(rows.at(-2)).toMatchObject({
			lines: [
				{ reach: { how: "call", number: "000-000-000" }, sub: "000-000-000" },
				{
					reach: { how: "text", number: "000000", word: "HOME" },
					sub: "Text HOME to 000000",
					title: "A text line",
				},
				{
					reach: { how: "call", number: "000" },
					sub: "National emergency · 000",
				},
			],
		});
	});

	const linesOf = (resources: Resource[]) => {
		const row = rowsOf([
			card(ACCEPTED, { kind: "crisis_resources", resources }),
		]).at(-1);
		return row?.kind === "crisis_resources" ? row.lines : [];
	};

	it("can open every line to call or text that a country has", () => {
		const listed = Object.values(COUNTRY_RESOURCES).flatMap(
			({ resources }) => resources
		);
		const texts = listed.filter(({ type }) => type === "text");
		const lines = linesOf(listed);
		expect(texts).not.toHaveLength(0);
		expect(lines.filter(({ reach }) => reach?.how === "text")).toHaveLength(
			texts.length
		);
		expect(lines.filter(({ reach }) => !reach)).toEqual([]);
	});

	it.each([
		["phone", "116 123", { how: "call", number: "116123" }],
		["phone", "+44 (0)20 7946 0000", { how: "call", number: "+4402079460000" }],
		["phone", "Ask for the crisis team", undefined],
		["phone", "116-123 or 999", undefined],
		["phone", "", undefined],
		["text", "Text 0477 131 114", { how: "text", number: "0477131114" }],
		["text", "SMS HOME to 741741", undefined],
		["text", "Text HOME to 741741, any time", undefined],
		["text", "Text us", undefined],
	] as const)(
		"shows a %s line that says %j, with a button only when it has a number",
		(type, value, reach) => {
			const line = {
				label: "A line",
				priority: 1,
				source: "crisis_line",
				type,
				value,
			} as const;
			expect(linesOf([line])).toEqual([{ reach, sub: value, title: "A line" }]);
		}
	);

	it("opens no day for a card given after midnight", () => {
		const late = message(2, true, "late", at(1, 23, 59));
		const reply = message(3, false, "reply", at(1, 23, 59));
		const guide = card(late, { kind: "xolacer_crisis_guide" }, at(0, 0));
		const rows = rowsOf([reply, guide, late]);
		expect(rows.map((row) => row.kind)).toEqual([
			"day",
			"message",
			"xolacer_crisis_guide",
			"message",
		]);
	});

	it("shows a card this build doesn't know as its fallback text", () => {
		const later = {
			...card(ACCEPTED, { kind: "xolacer_crisis_guide" }),
			card: { kind: "safety_tips" },
			fallbackText: "Some tips for staying safe",
		} as unknown as TimelineItem;
		expect(rowsOf([later]).at(-1)).toMatchObject({
			kind: "note",
			text: "Some tips for staying safe",
		});
	});

	it("reads down the page, oldest first, under the day it was said", () => {
		const rows = rowsOf([
			message(4, true, "today", at(0, 9)),
			message(3, false, "last night", at(1, 22)),
			message(2, false, "the day before", at(2, 22)),
		]);
		expect(
			rows.map((row) =>
				"label" in row ? row.label : "text" in row && row.text
			)
		).toEqual([
			expect.stringContaining("22"),
			"the day before",
			"Yesterday",
			"last night",
			"Today",
			"today",
		]);
	});

	it("gives each day's heading its own id, even one that shows twice", () => {
		const leaving = {
			clientId: "key",
			conversationId: "conversation",
			item: {
				...message(1.5, true, "just before midnight", at(1, 23, 59)),
				clientId: "key",
				state: "pending" as const,
			},
		};
		const items = [
			message(2, false, "today", at(0, 0, 1)),
			message(1, false, "last night", at(1, 22)),
		];
		const state = threadState(LIVE, THREAD, items, [leaving], NOW);
		const ids = state.phase === "ready" ? state.rows.map(({ id }) => id) : [];
		expect(ids).toHaveLength(6);
		expect(new Set(ids).size).toBe(6);
	});

	it("keeps a heading with the message it opens, as an older page adds to the day above", () => {
		const later = message(2, false, "later", at(0, 9));
		const headingOf = (items: TimelineItem[], id: string) => {
			const rows = rowsOf(items);
			return rows[rows.findIndex((row) => row.id === id) - 1]?.id;
		};
		const heading = headingOf([later], "item-2");
		const rows = rowsOf([later, message(1, false, "earlier", at(0, 8))]);
		// The list holds the first row it can still find in place, so one that moved would jump.
		expect(rows.map(({ id }) => id)).not.toContain(heading);
		const yesterday = message(1, false, "last night", at(1, 22));
		expect(headingOf([later, yesterday], "item-2")).toBe(heading);
	});

	it("groups what one person said within three minutes", () => {
		const rows = rowsOf([
			message(5, true, "mine", at(0, 9, 3)),
			message(4, false, "much later", at(0, 9, 2)),
			message(3, false, "third", at(0, 8, 58)),
			message(2, false, "second", at(0, 8, 57)),
			message(1, false, "first", at(0, 8, 55)),
		]);
		expect(messagesOf(rows)).toMatchObject([
			{ first: true, last: false, text: "first" },
			{ first: false, last: false, text: "second" },
			{ first: false, last: true, text: "third" },
			{ first: true, last: true, text: "much later" },
			{ first: true, last: true, text: "mine" },
		]);
	});

	it("breaks a group where something happened between", () => {
		const rows = rowsOf([
			message(3, false, "after", at(0, 9, 1)),
			{ ...ACCEPTED, createdAt: at(0, 9, 1), seq: 2 },
			message(1, false, "before", at(0, 9)),
		]);
		expect(messagesOf(rows)).toMatchObject([
			{ last: true, text: "before" },
			{ first: true, text: "after" },
		]);
	});

	it.each(["❤️", "👩‍👩‍👧", "🇬🇭", "🙏 🙏 🙏"])("draws %s big", (text) => {
		expect(messagesOf(rowsOf([message(1, true, text)]))[0]?.big).toBe(true);
	});

	it.each(["🙏🙏🙏🙏", "ok 🙏", "123"])("draws %s in a bubble", (text) => {
		expect(messagesOf(rowsOf([message(1, true, text)]))[0]?.big).toBe(false);
	});

	it("keeps a message's row when the server's copy replaces the one being sent", () => {
		const sent = { ...message(3, true, "hi"), clientId: "key" };
		const sending = {
			...sent,
			itemId: "not-yet" as TimelineItem["itemId"],
			state: "pending" as const,
		};
		expect(rowsOf([sending]).at(-1)?.id).toBe(rowsOf([sent]).at(-1)?.id);
	});
});
