import {
	COUNTRY_RESOURCES,
	type Resource,
} from "@xolace/backend/convex/lib/crisisResources";
import { describe, expect, it } from "vitest";
import {
	type Closed,
	canBlockIn,
	closedIn,
	closedOf,
	readThrough,
	stopsIn,
	type Thread,
	threadState,
} from "./chat-model";
import {
	ACCEPTED,
	at,
	CHECKED,
	card,
	ENDED,
	IN_CRISIS,
	LEFT_RESTING,
	MESSAGES,
	message,
	NOW,
	RESTED,
	THREAD,
	TIPS,
} from "./dev/fixtures";
import { itemText, type TimelineItem } from "./item-text";
import { type TimelineRow, timelineRows } from "./thread/timeline/rows";

const LIVE = { live: true };
const UNTIL = /^You can't send messages until .*15[^.]*$/;
const UNTIL_SENTENCE = /^You can't send messages until .*15.*\.$/;

function rowsOf(items: TimelineItem[]): TimelineRow[] {
	const state = threadState(LIVE, THREAD, items, [], NOW);
	return state.phase === "ready" ? state.rows : [];
}

const messagesOf = (rows: TimelineRow[]) =>
	rows.filter((row) => row.kind === "message");

describe("while Chat v1 isn't live", () => {
	it("holds, whatever else has arrived", () => {
		const off = { live: false };
		expect(threadState(off, THREAD, MESSAGES, [], NOW).phase).toBe("holding");
	});
});

describe("read receipts", () => {
	const mine = [2, 3, 4].map((n) => message(n, true, `m${n}`));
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
			event: { kind: "toString" as "rested" },
			fallbackText: "Something new",
		};
		expect(rowsOf([later]).at(-1)).toMatchObject({
			kind: "note",
			text: "Something new",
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

	it("shows a message with a part this build doesn't know as its fallback text", () => {
		const later = {
			...message(2, false, ""),
			fallbackText: "Photo",
			parts: [{ type: "image", url: "https://example.com/a.jpg" }],
		} as unknown as TimelineItem;
		expect(itemText(later, "River")).toBe("Photo");
		expect(messagesOf(rowsOf([later])).at(-1)).toMatchObject({ text: "Photo" });
	});

	it("shows a card this build doesn't know as its fallback text", () => {
		const later = {
			...card(ACCEPTED, { kind: "xolacer_crisis_guide" }),
			card: { kind: "rate" },
			fallbackText: "How was it?",
		} as unknown as TimelineItem;
		expect(rowsOf([later]).at(-1)).toMatchObject({
			kind: "note",
			text: "How was it?",
		});
	});

	it.each([
		{ canGoOn: true, kind: "warning" as const },
		{ canGoOn: false, kind: "warning" as const },
		{
			canGoOn: true,
			kind: "report_outcome" as const,
			outcome: "acted" as const,
		},
		{
			canGoOn: false,
			kind: "report_outcome" as const,
			outcome: "worry" as const,
		},
	])(
		"shows a card of Xolace's own days later, with no day over it: %o",
		(sent) => {
			const late = message(2, true, "late", at(3, 21));
			expect(rowsOf([card(late, sent), late]).slice(-2)).toEqual([
				expect.objectContaining({ kind: "message" }),
				{ ...sent, id: "card-2" },
			]);
		}
	);

	it("offers in a card only what they can still do", () => {
		const told = (closed?: Closed) =>
			timelineRows({
				closed,
				hasNewer: false,
				items: [
					card(ACCEPTED, { canGoOn: true, kind: "warning" }),
					card(ACCEPTED, {
						canGoOn: true,
						kind: "report_outcome",
						outcome: "acted",
					}),
				],
				now: NOW,
				offline: false,
				otherName: "River",
				outgoing: [],
			}).flatMap((row) => ("canGoOn" in row ? [[row.kind, row.canGoOn]] : []));
		const says = (warning: boolean, outcome: boolean) =>
			expect.arrayContaining([
				["warning", warning],
				["report_outcome", outcome],
			]);
		expect(told()).toEqual(says(true, true));
		// Locked, resting or restricted: they can still report or block.
		expect(told({ text: "" })).toEqual(says(false, true));
		// Over, or they have blocked the other.
		expect(told({ ended: true, text: "" })).toEqual(says(false, false));
	});

	it("shows an outcome this build doesn't know as its fallback text", () => {
		const later = {
			...card(ACCEPTED, {
				canGoOn: true,
				kind: "report_outcome",
				outcome: "acted",
			}),
			card: { canGoOn: true, kind: "report_outcome", outcome: "later" },
			fallbackText: "We read your report.",
		} as unknown as TimelineItem;
		expect(rowsOf([later]).at(-1)).toMatchObject({
			kind: "note",
			text: "We read your report.",
		});
	});

	it("opens on the safety tips, before the request that was accepted", () => {
		const tips = { ...TIPS, createdAt: ACCEPTED.createdAt };
		expect(rowsOf([ACCEPTED, tips]).map(({ kind }) => kind)).toEqual([
			"day",
			"safety_tips",
			"note",
		]);
	});

	it.each([
		{ mine: true, text: "You asked to talk again" },
		{ mine: false, text: "River asked to talk again" },
	])("says who asked again: $text", ({ mine, text }) => {
		const again = {
			...ACCEPTED,
			event: { kind: "asked_again" as const },
			mine,
		};
		expect(rowsOf([again]).at(-1)).toMatchObject({ kind: "note", text });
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
			{ ...ACCEPTED, createdAt: at(0, 9, 1), place: 2 },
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

describe("a chat that rests, comes back and ends", () => {
	const happened = (kind: string, mine: boolean, more = {}): TimelineItem => ({
		...ACCEPTED,
		event: { kind: kind as "rested", ...more },
		itemId: `${kind}-${mine}` as TimelineItem["itemId"],
		mine,
	});
	const notes = (items: TimelineItem[]) =>
		rowsOf(items).flatMap((row) => (row.kind === "note" ? [row.text] : []));

	it.each([
		["rested", false, "River rested this chat"],
		["picked_back_up", true, "You picked this back up"],
	])("says who did it: %s, mine %s", (kind, mine, text) => {
		expect(notes([happened(kind, mine)])).toEqual([text]);
	});

	it("says nobody did it when it went quiet", () => {
		expect(notes([happened("rested", false, { quiet: true })])).toEqual([
			"This chat went quiet, so it's resting",
		]);
	});

	it("is read through as it comes back, which has the ordinal of the message before it", () => {
		const theirs = message(7, false, "Goodnight");
		const back = {
			...happened("picked_back_up", false),
			ordinal: theirs.ordinal,
		};
		expect(readThrough([back, theirs])).toBe(back.itemId);
	});

	it("shows the last of events with nothing between them, and its day once", () => {
		const [last] = RESTED;
		expect(notes(RESTED)).toEqual([
			"River accepted the request",
			"River rested this chat",
		]);
		const nextDay = { ...last, createdAt: at(-1, 9) } as TimelineItem;
		const rows = rowsOf([nextDay, ...RESTED.slice(1)]);
		expect(rows.slice(-2)).toMatchObject([
			{ kind: "day" },
			{ kind: "note", text: "River rested this chat" },
		]);
		expect(rows.at(-3)?.kind).toBe("message");
	});

	const stoppedIn = (composer: object, refused?: string) => {
		const state = threadState(
			LIVE,
			{ ...THREAD, composer: composer as (typeof THREAD)["composer"] },
			RESTED,
			LEFT_RESTING,
			NOW,
			{ refused }
		);
		return state.phase === "ready"
			? messagesOf(state.rows)
					.slice(-2)
					.map(({ again, blocked, notSent, pickUp }) => ({
						again,
						pickUp,
						why: notSent ?? blocked?.reason,
					}))
			: [];
	};

	it("offers to pick it back up under what it stopped, only while it rests", () => {
		const [checked, waiting] = [
			"The chat went to rest before this could be sent.",
			"This chat is resting.",
		];
		expect(stoppedIn({ state: "resting" })).toEqual([
			{ again: undefined, pickUp: true, why: checked },
			{ again: false, pickUp: true, why: waiting },
		]);
		expect(stoppedIn({ state: "ended" })).toEqual([
			{ again: undefined, pickUp: false, why: checked },
			{ again: false, pickUp: false, why: "This chat has ended." },
		]);
		expect(stoppedIn({ state: "locked" })).toEqual([
			{ again: undefined, pickUp: false, why: checked },
			{
				again: false,
				pickUp: false,
				why: "Xolace has stopped messages in this chat.",
			},
		]);
	});

	it.each(["locked", "restricted"] as const)(
		"says why one that was refused as %s can't go now, and lets it go once it can",
		(reason) => {
			const last = (composer: object, status: "closed" | "open" = "open") => {
				const state = threadState(
					LIVE,
					{ ...THREAD, composer: composer as Thread["composer"], status },
					MESSAGES,
					LEFT_RESTING.map((out) => ({
						...out,
						refusal: { reason, until: at(1, 9) },
					})),
					NOW
				);
				const row =
					state.phase === "ready" ? messagesOf(state.rows).at(-1) : undefined;
				return [row?.notSent, row?.again];
			};
			expect(last({ state: "can_send" })).toEqual(["tap to send", true]);
			expect(last({ state: "locked" })).toEqual([
				"Xolace has stopped messages in this chat.",
				false,
			]);
			// Another restriction than the one it met.
			expect(last({ state: "restricted", until: at(0, 23, 15) })).toEqual([
				expect.stringMatching(UNTIL_SENTENCE),
				false,
			]);
			expect(last({ state: "resting" })).toEqual([
				"This chat is resting.",
				false,
			]);
			expect(last({ state: "restricted" }, "closed")).toEqual([
				"This chat has ended.",
				false,
			]);
		}
	);

	it("offers it under nothing that was stopped for another reason", () => {
		const [last, ...before] = MESSAGES;
		const state = threadState(
			LIVE,
			{ ...THREAD, composer: { state: "resting" } },
			[
				{
					...(last as TimelineItem),
					blocked: { reason: "threat", text: "This looks like a threat." },
					mine: true,
					state: "blocked",
				},
				...before,
			],
			LEFT_RESTING.map((out) => ({
				...out,
				refusal: { reason: "too_long" as const },
			})),
			NOW
		);
		const rows = state.phase === "ready" ? messagesOf(state.rows) : [];
		expect(rows.slice(-2).map(({ pickUp }) => pickUp)).toEqual([false, false]);
	});

	it("lets the waiting one be sent once it is picked back up", () => {
		expect(stoppedIn({ state: "can_send" }).at(-1)).toEqual({
			again: true,
			pickUp: false,
			why: "tap to send",
		});
	});

	it("offers a way back from resting only, refused or not", () => {
		const resting = { state: "resting" } as const;
		expect(closedOf(resting)).toMatchObject({
			canPickUp: true,
			title: "This chat is resting",
		});
		expect(closedOf(resting, "They're full.")).toEqual({
			canPickUp: true,
			text: "They're full.",
			title: "You can't pick this up yet",
		});
		const over = closedOf({ state: "ended" });
		expect(over).toMatchObject({ ended: true, title: "This chat has ended" });
		// It never says that someone blocked.
		expect(closedOf({ state: "blocked", text: "Blocked." })).toEqual(over);
		expect(
			closedOf({ state: "locked", text: "Stopped." }, "Full.")?.title
		).toBe("Xolace has stopped messages in this chat");
	});

	it("says what a lock leaves them, and where help is", () => {
		const locked = closedOf({ state: "locked", text: "Stopped." });
		expect(locked).toMatchObject({
			spoken:
				"You can both still read it. Your other chats aren't affected. Need help now? Tap the Get help now button at the top, any time.",
			text: "You can both still read it. Your other chats aren't affected. Need help now? Tap the red lifebuoy at the top, any time.",
			title: "Xolace has stopped messages in this chat",
		});
	});

	it("says until when a restriction runs, that it is everywhere, and where help is", () => {
		const until = at(0, 23, 15);
		const restricted = closedOf({
			state: "restricted",
			text: "Not now.",
			until,
		});
		expect(restricted).toMatchObject({
			spoken:
				"This is for breaking our chat rules and applies to every chat. You can still read them. Need help now? Tap the Get help now button at the top, any time.",
			text: "This is for breaking our chat rules and applies to every chat. You can still read them. Need help now? Tap the red lifebuoy at the top, any time.",
			title: expect.stringMatching(UNTIL),
		});
		// One without an end is still said in words.
		expect(closedOf({ state: "restricted" })?.title).toBe(
			"You can't send messages right now"
		);
	});

	it.each(["restricted", "locked", "resting"] as const)(
		"says that a chat has ended before that it is %s",
		(state) => {
			const over = {
				...THREAD,
				composer: { state, until: at(0, 23, 15) },
				role: "xolacer" as const,
				status: "closed" as const,
			};
			expect(closedIn(over)).toEqual({
				ended: true,
				text: "You can still read it.",
				title: "This chat has ended",
			});
			expect(stopsIn(over)).toEqual([]);
		}
	);

	it("leaves a restricted or locked Xolacer Rest and End", () => {
		const theirs = { ...THREAD, role: "xolacer" as const };
		for (const state of ["restricted", "locked"] as const) {
			expect(stopsIn({ ...theirs, composer: { state } })).toEqual([
				"rest",
				"end",
			]);
		}
	});

	it("gives only the Xolacer Rest and End, while there is something to stop", () => {
		const theirs = { ...THREAD, role: "xolacer" as const };
		expect(stopsIn(theirs)).toEqual(["rest", "end"]);
		expect(
			stopsIn({ ...theirs, composer: { state: "resting" }, status: "resting" })
		).toEqual(["end"]);
		expect(
			stopsIn({ ...theirs, composer: { state: "ended" }, status: "closed" })
		).toEqual([]);
		expect(stopsIn({ ...theirs, composer: { state: "blocked" } })).toEqual([]);
		expect(stopsIn(THREAD)).toEqual([]);
	});

	it("tells the one who blocked that they did, and the other only that it ended", () => {
		const over = {
			...THREAD,
			composer: { state: "ended" as const },
			status: "closed" as const,
		};
		expect(closedIn({ ...over, youBlocked: true })).toEqual({
			ended: true,
			text: "You can still read it.",
			title: "You blocked River",
		});
		expect(closedIn(over)).toEqual(closedOf(over.composer));
	});

	it("tells them so while Xolace restricts them too, since the block outlasts that", () => {
		const restricted = {
			...THREAD,
			composer: { state: "restricted" as const, until: 1 },
			role: "xolacer" as const,
			status: "closed" as const,
			youBlocked: true,
		};
		expect(closedIn(restricted)).toMatchObject({
			ended: true,
			title: "You blocked River",
		});
		expect(stopsIn(restricted)).toEqual([]);
	});

	it("says who ended it only to the one who did, on the timeline and in the list", () => {
		const [ended] = ENDED as [TimelineItem];
		expect(itemText(ended, "River")).toBe("This chat has ended");
		expect(itemText({ ...ended, mine: true }, "River")).toBe(
			"You ended this chat"
		);
	});

	it("offers Block to both, wherever the chat stands, until they have", () => {
		expect(canBlockIn(THREAD)).toBe(true);
		const over = {
			...THREAD,
			composer: { state: "ended" as const },
			role: "xolacer" as const,
			status: "closed" as const,
		};
		expect(canBlockIn(over)).toBe(true);
		expect(canBlockIn({ ...over, youBlocked: true })).toBe(false);
		expect(canBlockIn({ ...THREAD, kind: "announcements" })).toBe(false);
	});
});
