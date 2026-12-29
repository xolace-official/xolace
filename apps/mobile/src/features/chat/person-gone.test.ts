/** What is left of someone whose account is deleted, to the person who keeps the chat. */
import { expect, it } from "vitest";
import { canBlockIn, type Thread, threadState } from "./chat-model";
import {
	FROM_ME_GONE,
	INBOX,
	NOW,
	PERSON_GONE,
	PERSON_GONE_ITEMS,
	THREAD,
} from "./dev/fixtures";
import type { TimelineItem } from "./item-text";
import { chatListState } from "./list/list-model";
import { askedOf } from "./report/report-model";
import { rowOf, sheetOf, stripOf } from "./waiting/waiting-model";

const LIVE = { live: true };
const GONE: Thread = { ...THREAD, ...PERSON_GONE };

function readyWith(items: TimelineItem[]) {
	const state = threadState(LIVE, GONE, items, [], NOW);
	if (state.phase !== "ready") {
		throw new Error("The chat isn't there");
	}
	return state;
}

it("calls them a deleted account over the chat, and this person in its lines", () => {
	const { closed, deleted, name, otherName, rows } =
		readyWith(PERSON_GONE_ITEMS);
	expect({ deleted, name, otherName }).toEqual({
		deleted: true,
		name: "Deleted account",
		otherName: "This person",
	});
	expect(closed).toMatchObject({
		text: "You can still read it.",
		title: "This chat has ended",
	});
	const texts = rows.map((row) => ("text" in row ? row.text : undefined));
	expect(texts).toContain("This person accepted the request");
	expect(texts).toContain("This message was deleted");
	expect(JSON.stringify(rows)).not.toContain("Deleted account");
});

it("lists the chat under that name, and says who did the last thing in a sentence", () => {
	const listed = (lastItem: TimelineItem | undefined) => {
		const [row] = INBOX.map((one) => ({
			...one,
			...PERSON_GONE,
			lastItem: lastItem ?? null,
		}));
		const state = chatListState({
			inbox: row && [row],
			now: NOW,
			status: LIVE,
		});
		return state.phase === "ready" ? state.rows[0] : undefined;
	};
	expect(listed(PERSON_GONE_ITEMS[1])).toMatchObject({
		avatarUrl: undefined,
		deleted: true,
		name: "Deleted account",
		preview: { text: "This person rested this chat" },
		said: { text: "This person rested this chat" },
	});
});

it("has nobody to block", () => {
	expect(canBlockIn(THREAD)).toBe(true);
	expect(canBlockIn(GONE)).toBe(false);
});

it("still lets them be reported, in words that fit", () => {
	expect(askedOf({ name: "this person", sees: "chat" }, false)).toEqual({
		line: "Xolace's team will see the latest messages here. This person isn't told that you reported them.",
		title: "Why are you reporting this person?",
	});
});

it("answers a request to a Xolacer who is gone without a name", () => {
	const now = NOW.getTime();
	const [declined, expired] = stripOf(FROM_ME_GONE, now);
	expect(declined).toMatchObject({
		deleted: true,
		line: "You can ask someone else.",
		title: "This Xolacer couldn't take this one on",
	});
	expect(expired).toMatchObject({
		line: "There was no answer in 48 hours.",
		title: "Your request ran out",
	});
	const row = rowOf(FROM_ME_GONE, expired?.id ?? "", now);
	expect(row && sheetOf(row, 0)).toEqual({
		body: "There was no answer in 48 hours.",
		title: "Your request ran out",
		ways: ["others"],
	});
});
