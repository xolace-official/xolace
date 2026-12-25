import { describe, expect, it } from "vitest";
import { chatListState, threadState } from "./chat-model";
import {
	ACCEPTED,
	at,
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

	it("reads down the page, oldest first, under the day it was said", () => {
		const rows = rowsOf([
			message(4, true, "today", at(0, 9)),
			message(3, false, "last night", at(1, 22)),
			message(2, false, "the day before", at(2, 22)),
		]);
		expect(
			rows.map((row) => (row.kind === "day" ? row.label : row.text))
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
