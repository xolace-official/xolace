import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { shownOpening } from "@/lib/shown-opening";
import { COPY } from "./copy";
import { BUSY_MESSAGE, LIMIT_MESSAGE, RESOURCES } from "./dev/fixtures";
import {
	cutLine,
	dayPartAt,
	openingFor,
	resourceRows,
	stageOf,
	stillSeen,
	stuckCard,
	unreachableLine,
	waitError,
} from "./reflect-model";

describe("stageOf", () => {
	it("waits while processing, and on an error (the words are kept there)", () => {
		expect(stageOf("processing")).toBe("wait");
		expect(stageOf("error")).toBe("wait");
	});
});

describe("openingFor", () => {
	const line = {
		ref: "session1",
		source: "past_moment",
		text: "I said I was fine.\nI wasn’t.",
	} as const;
	const chosen = {
		fromEntryId: "entry1" as Id<"library_entries">,
		text: "What would you say to them now?",
	};

	it("puts their own line first, then a question they chose, then late night", () => {
		expect(openingFor({ chosen, late: true, line })).toEqual({
			kind: "line",
			ref: "session1",
			source: "past_moment",
			text: "I said I was fine.",
		});
		expect(openingFor({ chosen, late: true, line: null })).toEqual({
			kind: "question",
			ref: "entry1",
			source: "library",
			text: "What would you say to them now?",
		});
		expect(openingFor({ chosen: null, late: true, line: null })).toEqual({
			kind: "question",
			source: "late",
			text: "What’s carrying over?",
		});
		expect(openingFor({ chosen: null, late: false, line: null })).toEqual({
			kind: "question",
			source: "default",
			text: "What’s sitting with you right now?",
		});
	});

	it("asks a picked question after late night's, and before the default", () => {
		const picked = { questionId: "q1", text: "What is today asking of you?" };
		expect(
			openingFor({ chosen: null, late: true, line: null, picked }).source
		).toBe("late");
		expect(openingFor({ chosen, late: false, line: null, picked }).source).toBe(
			"library"
		);
		expect(
			openingFor({ chosen: null, late: false, line: null, picked })
		).toEqual({
			kind: "question",
			ref: "q1",
			source: "picked",
			text: "What is today asking of you?",
		});
	});

	it("knows a monthly event's question from a library read's", () => {
		const monthly = {
			eventId: "event1" as Id<"monthlyEvents">,
			text: "Who showed up for you?",
		};
		expect(openingFor({ chosen: monthly, late: false, line: null })).toEqual({
			kind: "question",
			ref: "event1",
			source: "monthly",
			text: "Who showed up for you?",
		});
	});

	it("keeps a long line as it was cut on screen", () => {
		const opening = openingFor({
			chosen: null,
			late: false,
			line: { source: "quote_reply", text: "a".repeat(200) },
		});
		expect(opening.text).toBe(`${"a".repeat(88)}…`);
		expect(shownOpening(opening)).toBe(`You wrote: “${opening.text}”`);
	});
});

describe("dayPartAt", () => {
	const at = (day: number, hour: number) => new Date(2026, 5, day, hour);
	const NIGHT = dayPartAt(at(10, 23), false);

	it("changes with the part of the day, late night, and the day", () => {
		const parts = [9, 13, 18].map((hour) => dayPartAt(at(10, hour), false));
		expect(new Set([...parts, dayPartAt(at(10, 23), true)]).size).toBe(4);
		expect(dayPartAt(at(11, 9), false)).not.toBe(parts[0]);
	});

	it("counts the hours after midnight as the night before", () => {
		expect(dayPartAt(at(11, 3), false)).toBe(NIGHT);
		expect(dayPartAt(at(11, 4), false)).not.toBe(NIGHT);
	});
});

describe("stillSeen", () => {
	const none = { chosen: null, late: false, line: null };
	const first = openingFor(none);

	it("keeps what they are looking at when a question arrives late or the hour turns", () => {
		const picked = { questionId: "q1", text: "What is today asking of you?" };
		expect(stillSeen(first, openingFor({ ...none, picked }))).toBe(first);
		expect(stillSeen(first, openingFor({ ...none, late: true }))).toBe(first);
	});

	it("gives way to a line they brought", () => {
		const line = openingFor({
			...none,
			line: { source: "quote_reply", text: "I miss it" },
		});
		expect(stillSeen(first, line)).toBe(line);
	});
});

describe("resourceRows", () => {
	it("puts the lowest priority first and opens each by its kind", () => {
		const rows = resourceRows(RESOURCES);
		expect(rows.map((r) => r.name)[0]).toBe("Xolace support");
		expect(rows[0].href).toBe("mailto:support@xolaceinc.com");
		expect(rows[1].href).toBe("tel:0800678678");
		expect(rows[1].sub).toBe("0800 678 678 · free, 24/7");
		expect(rows.at(-1)?.href).toBe("https://findahelpline.com");
	});
});

describe("a held send's wait", () => {
	it("says the words haven't gone, never that Reflect can be closed on them", () => {
		const { held, ...sent } = COPY.wait;
		expect(stuckCard("reachable", true)).toBe(`${held.slow} ${held.card}`);
		expect(stuckCard("offline", true)).toBe(held.card);
		expect(unreachableLine("offline", true)).toBe(held.offline);
		expect(unreachableLine("cant_reach", true)).toBe(held.cantReach);
		expect(stuckCard("reachable", false)).toBe(sent.slow);
		expect(stuckCard("offline", false)).toBe(sent.unreachableCard);
		expect(unreachableLine("offline", false)).toBe(sent.offline);
	});
});

describe("waitError", () => {
	it("offers support, not a retry, when the safeguard said no", () => {
		expect(waitError("content_policy_violation", "plus")).toEqual({
			body: COPY.wait.rejected,
			kind: "rejected",
		});
	});

	it("offers help beside the retry when an outage left the words unread", () => {
		expect(waitError(BUSY_MESSAGE, "free", "entry_unread")).toEqual({
			body: `${BUSY_MESSAGE} ${COPY.wait.unreadHelp}`,
			kind: "unread",
		});
	});

	it("keeps Try again at the cap for Plus or while Xolace+ loads, and for other failures", () => {
		expect(waitError(LIMIT_MESSAGE, "plus").kind).toBe("failed");
		expect(waitError(LIMIT_MESSAGE, "loading").kind).toBe("failed");
		expect(waitError("Network down", "free")).toEqual({
			body: "Network down",
			kind: "failed",
		});
	});

	it("reads the session's error code before its message", () => {
		expect(
			waitError("Rephrased refusal", "plus", "content_policy_violation")
		).toEqual({
			body: COPY.wait.rejected,
			kind: "rejected",
		});
		expect(
			waitError("Slow down a little.", "free", "reflection_rate_limited")
		).toEqual({
			body: `Slow down a little. ${COPY.wait.limitMore}`,
			kind: "limit",
		});
		expect(
			waitError("Slow down a little.", "plus", "reflection_rate_limited").kind
		).toBe("failed");
	});
});

it("cuts a long peer line at a word, with no loose punctuation before the dots", () => {
	const said =
		"I keep telling everyone that I am doing perfectly fine, at work,";
	expect(cutLine(`${said} and then nobody ever asks`)).toBe(
		"I keep telling everyone that I am doing perfectly fine, at work, and then nobody…"
	);
	expect(cutLine(`${said} and then no, unbelievably so`)).toBe(
		"I keep telling everyone that I am doing perfectly fine, at work, and then no…"
	);
	expect(cutLine(said)).toBe(said);
	// With no spaces to cut at, an emoji is kept whole or left out.
	const unspaced = `${"我".repeat(79)}😔`;
	expect(cutLine(`${unspaced}${"我".repeat(10)}`)).toBe(`${unspaced}…`);
});
