import { describe, expect, it } from "vitest";
import { type FromMe, newsOf, sheetOf, stripOf } from "./waiting-model";

const NOW = Date.UTC(2026, 11, 24, 12);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const waitsOn = (name: string, left: number) =>
	({
		name,
		requestExpiresAt: NOW + left,
		requestedAt: NOW + left - 48 * HOUR,
		requestId: name.toLowerCase(),
		xolacerProfileId: `profile-${name}`,
	}) as unknown as FromMe["outgoing"][number];
const answerOf = (
	name: string,
	answer: "declined" | "expired" = "declined",
	canOpen = true
) =>
	({
		answer,
		canOpen,
		name,
		requestId: name.toLowerCase(),
		shown: false,
		xolacerProfileId: `profile-${name}`,
	}) as unknown as FromMe["answered"][number];
const from = (
	outgoing: FromMe["outgoing"],
	answered: FromMe["answered"] = []
): FromMe => ({ answered, outgoing });

describe("the strip's rows", () => {
	it.each([
		[
			47 * HOUR + 59 * MINUTE,
			"47h left to answer · we'll let you know",
			"47 hours left to answer",
		],
		[HOUR, "1h left to answer · we'll let you know", "1 hour left to answer"],
		[
			12 * MINUTE + 1,
			"12 min left to answer · we'll let you know",
			"12 minutes left to answer",
		],
		[
			MINUTE - 1,
			"Less than a minute left to answer",
			"Less than a minute left to answer",
		],
	])("says how long %i ms is", (left, line, spoken) => {
		expect(stripOf(from([waitsOn("Amara", left)]), NOW)).toMatchObject([
			{
				kind: "waiting",
				line,
				spoken: `Waiting on Amara. ${spoken}.`,
				title: "Waiting on Amara",
			},
		]);
	});

	it("empties the ring over the 48 hours, and never past either end", () => {
		const left = (ms: number) =>
			stripOf(from([waitsOn("Amara", ms)]), NOW)[0]?.left;
		expect(left(48 * HOUR)).toBe(1);
		expect(left(12 * HOUR)).toBe(0.25);
		// This phone's clock can be behind the server's, or ahead of it.
		expect(left(50 * HOUR)).toBe(1);
		expect(left(-HOUR)).toBe(0);
	});

	it("doesn't say how long is left of one that has run out by the clock, out of reach", () => {
		const [row] = stripOf(
			from([waitsOn("Amara", -MINUTE)]),
			NOW,
			"Needs a connection"
		);
		expect(row).toMatchObject({
			line: "Needs a connection",
			spoken: "Waiting on Amara. Needs a connection.",
		});
	});

	it("says what became of a request, with no ring", () => {
		const rows = stripOf(
			from([], [answerOf("Amara"), answerOf("Theo", "expired")]),
			NOW
		);
		expect(rows.map(({ left }) => left)).toEqual([undefined, undefined]);
		expect(rows).toMatchObject([
			{
				kind: "declined",
				line: "You can ask someone else.",
				spoken: "Amara couldn't take this one on. You can ask someone else.",
				title: "Amara couldn't take this one on",
			},
			{
				kind: "expired",
				line: "There was no answer in 48 hours.",
				title: "Your request to Theo ran out",
			},
		]);
	});

	it("has the answers first, then the one that runs out first", () => {
		const rows = stripOf(
			from(
				[waitsOn("Amara", 9 * HOUR), waitsOn("Theo", 2 * HOUR)],
				[answerOf("Kai")]
			),
			NOW
		);
		expect(rows.map(({ name }) => name)).toEqual(["Kai", "Theo", "Amara"]);
	});

	it("has two answers at a time, so that the chats stay in sight", () => {
		const rows = stripOf(
			from(
				[waitsOn("Amara", HOUR)],
				[answerOf("Kai"), answerOf("Theo"), answerOf("River")]
			),
			NOW
		);
		expect(rows.map(({ name }) => name)).toEqual(["Kai", "Theo", "Amara"]);
	});
});

describe("what a row opens", () => {
	const sheet = (fromMe: FromMe) => {
		const [row] = stripOf(fromMe, NOW);
		return row && sheetOf(row, fromMe.outgoing.length);
	};
	it("says what happens next, and leads to someone else", () => {
		expect(sheet(from([waitsOn("Amara", HOUR)]))).toMatchObject({
			title: "Amara has your request",
			ways: ["others"],
		});
	});
	it("leads nowhere while they wait on two, the most there can be", () => {
		expect(
			sheet(from([waitsOn("Amara", HOUR), waitsOn("Theo", 2 * HOUR)]))?.ways
		).toEqual([]);
	});
	it("never says when they can ask again after a no", () => {
		expect(sheet(from([], [answerOf("Amara")]))).toEqual({
			body: "You can ask someone else whenever you're ready.",
			title: "Amara couldn't take this one on",
			ways: ["others"],
		});
	});
	it("leads to the page of one who didn't answer, where it can be opened", () => {
		expect(sheet(from([], [answerOf("Amara", "expired")]))).toEqual({
			body: "There was no answer in 48 hours. Amara may just have been busy.",
			title: "Your request to Amara ran out",
			ways: ["page", "others"],
		});
		expect(
			sheet(from([], [answerOf("Amara", "expired", false)]))?.ways
		).toEqual(["others"]);
	});
});

describe("what a screen reader is told", () => {
	const amara = waitsOn("Amara", HOUR);
	const chat = (name: string, status = "open") =>
		({ counterpart: { nameShown: name }, status }) as never;
	it("says that one accepted, once the chat is there", () => {
		expect(newsOf(from([amara]), from([]), [chat("Amara")])).toEqual([
			"Amara accepted. Your chat is in the list.",
		]);
		expect(newsOf(from([amara]), from([]), [chat("Amara", "resting")])).toEqual(
			[]
		);
		expect(newsOf(from([amara]), from([]), [chat("Theo")])).toEqual([]);
	});
	it("says what became of one they were waiting on", () => {
		expect(newsOf(from([amara]), from([], [answerOf("Amara")]), [])).toEqual([
			"Amara couldn't take this one on.",
		]);
		expect(
			newsOf(from([amara]), from([], [answerOf("Amara", "expired")]), [])
		).toEqual(["Your request to Amara ran out."]);
	});
	it("says nothing of one that still waits, or that was answered before", () => {
		expect(newsOf(from([amara]), from([amara]), [chat("Amara")])).toEqual([]);
		expect(
			newsOf(from([], [answerOf("Amara")]), from([], [answerOf("Amara")]), [])
		).toEqual([]);
	});
});
