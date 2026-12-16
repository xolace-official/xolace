/**
 * The memory item extractor's reply (#1078): what a model's answer becomes,
 * however it is wrapped, and what is dropped when it strays from the shape.
 */
import { describe, expect, it } from "vitest";
import { buildExtractionPrompt, parseExtractionReply } from "./memoryItems";

const reply = (items: unknown[]) => JSON.stringify({ items });

const KNOWN = { refs: ["i1", "i2"], sessions: 2 };

describe("parseExtractionReply", () => {
	it("reads each item with the session it came from", () => {
		const parsed = parseExtractionReply(
			reply([
				{
					importance: "high",
					origin: "stated",
					quote: "my sister Ama",
					session: 2,
					text: "Their sister is Ama.",
					type: "person",
				},
				{
					importance: "low",
					origin: "inferred",
					same_as: "i1",
					session: 1,
					text: "Work drains them.",
					type: "fact",
				},
			]),
			KNOWN
		);
		expect(parsed).toEqual([
			{
				item: {
					importance: 0.9,
					origin: "stated",
					quote: "my sister Ama",
					text: "Their sister is Ama.",
					type: "person",
				},
				session: 2,
			},
			{
				item: {
					importance: 0.3,
					origin: "inferred",
					sameAs: "i1",
					text: "Work drains them.",
					type: "fact",
				},
				session: 1,
			},
		]);
	});

	it("reads a reply wrapped in a code fence or prose", () => {
		const items = [
			{
				origin: "stated",
				quote: "I hate mornings",
				session: 1,
				text: "They hate mornings.",
				type: "preference",
			},
		];
		const fenced = `Here you go:\n\`\`\`json\n${reply(items)}\n\`\`\``;
		expect(parseExtractionReply(fenced, KNOWN)).toHaveLength(1);
	});

	it("keeps a new version's link to the item it replaces", () => {
		const [parsed] = parseExtractionReply(
			reply([
				{
					origin: "stated",
					quote: "I moved to Leeds",
					session: 1,
					text: "They live in Leeds.",
					type: "fact",
					updates: "i2",
				},
			]),
			KNOWN
		);
		expect(parsed?.item.updates).toBe("i2");
	});

	it.each(["urgent", "toString", "constructor", undefined])(
		"weighs an importance of %s as medium",
		(importance) => {
			const [parsed] = parseExtractionReply(
				reply([
					{
						importance,
						origin: "inferred",
						session: 1,
						text: "Work drains them.",
						type: "fact",
					},
				]),
				KNOWN
			);
			expect(parsed?.item.importance).toBe(0.6);
		}
	);

	it.each([
		["a type extraction may not write", { type: "tool" }],
		["an unknown type", { type: "opinion" }],
		["no text", { text: "" }],
		["a session it was not given", { session: 3 }],
		["an unknown origin", { origin: "maybe" }],
	])("drops an item with %s", (_case, overrides) => {
		const parsed = parseExtractionReply(
			reply([
				{
					origin: "stated",
					quote: "I hate mornings",
					session: 1,
					text: "They hate mornings.",
					type: "preference",
					...overrides,
				},
			]),
			KNOWN
		);
		expect(parsed).toEqual([]);
	});

	it("forgets a link to an item it was not shown", () => {
		const [parsed] = parseExtractionReply(
			reply([
				{
					origin: "stated",
					same_as: "i9",
					session: 1,
					text: "They hate mornings.",
					type: "preference",
					updates: "i7",
				},
			]),
			KNOWN
		);
		expect(parsed?.item.sameAs).toBeUndefined();
		expect(parsed?.item.updates).toBeUndefined();
	});

	it.each(["", "not json", '{"items": "none"}', "[]"])(
		"reads nothing from %j",
		(raw) => {
			expect(parseExtractionReply(raw, KNOWN)).toEqual([]);
		}
	);
});

describe("parseExtractionReply, tools (#1079)", () => {
	const tool = (details: unknown, type = "tool") => ({
		importance: "medium",
		origin: "stated",
		quote: "the walk really helped",
		session: 1,
		text: "A walk helps them.",
		tool: details,
		type,
	});

	it("reads a tool with when to use it, its steps and how to tell", () => {
		const [parsed] = parseExtractionReply(
			reply([
				tool({
					how_to_tell: " They come back calmer. ",
					steps: [" Step outside ", "", 4, "Walk round the block"],
					when_to_use: " When work gets loud. ",
				}),
			]),
			KNOWN
		);
		expect(parsed?.item.tool).toEqual({
			howToTell: "They come back calmer.",
			steps: ["Step outside", "Walk round the block"],
			whenToUse: "When work gets loud.",
		});
	});

	it("drops a tool with no moment to use it in", () => {
		expect(
			parseExtractionReply(
				reply([tool({ steps: ["Walk"] }), tool(undefined)]),
				KNOWN
			)
		).toEqual([]);
	});

	it("keeps a few steps, not a manual", () => {
		const steps = Array.from({ length: 12 }, (_, i) => `Step ${i + 1}`);
		const [parsed] = parseExtractionReply(
			reply([tool({ steps, when_to_use: "When work gets loud." })]),
			KNOWN
		);
		expect(parsed?.item.tool?.steps).toEqual(steps.slice(0, 6));
	});

	it("gives no tool details to an item that is not a tool", () => {
		const [parsed] = parseExtractionReply(
			reply([tool({ when_to_use: "When work gets loud." }, "preference")]),
			KNOWN
		);
		expect(parsed?.item.type).toBe("preference");
		expect(parsed?.item.tool).toBeUndefined();
	});
});

describe("buildExtractionPrompt", () => {
	const prompt = buildExtractionPrompt({
		doNotRecord: ["my ex"],
		known: [
			{
				origin: "stated",
				ref: "i1",
				status: "declined",
				text: "They drink every night.",
				type: "fact",
			},
		],
		sessions: [
			{ peopleOnly: false, text: "I hate mornings." },
			{ peopleOnly: true, text: "My brother Kofi called." },
		],
	});

	it("numbers each session and marks one that yields people only", () => {
		expect(prompt.user).toContain("Session 1");
		expect(prompt.user).toContain("I hate mornings.");
		expect(prompt.user).toMatch(
			/Session 2 \(people and upcoming events only\)/
		);
	});

	it("shows what is already kept, by ref, and the do-not-record list", () => {
		expect(prompt.user).toContain("i1");
		expect(prompt.user).toContain("declined");
		expect(prompt.user).toContain("my ex");
	});
});

describe("upcoming events (#1084)", () => {
	const event = (details: unknown) => ({
		event: details,
		importance: "high",
		origin: "stated",
		quote: "My interview is Thursday",
		session: 1,
		text: "They have a job interview on Thursday 17 December.",
		type: "upcoming_event",
	});

	it("reads an event's day, and whether it comes every year", () => {
		const parsed = parseExtractionReply(
			reply([
				event({ date: " 2026-12-17 " }),
				event({ date: "2026-03-03", yearly: true }),
			]),
			KNOWN
		);
		expect(parsed.map((p) => p.item.event)).toEqual([
			{ date: "2026-12-17" },
			{ date: "2026-03-03", recurs: "yearly" },
		]);
	});

	it("drops an event with no day", () => {
		expect(
			parseExtractionReply(
				reply([event(undefined), event({ yearly: true }), event({ date: 17 })]),
				KNOWN
			)
		).toEqual([]);
	});

	it("gives no day to an item that is not an upcoming event", () => {
		const [parsed] = parseExtractionReply(
			reply([{ ...event({ date: "2026-12-17" }), type: "fact" }]),
			KNOWN
		);
		expect(parsed?.item.event).toBeUndefined();
	});

	it("tells the model each session's day, and each kept event's", () => {
		const { user } = buildExtractionPrompt({
			doNotRecord: [],
			known: [
				{
					event: { date: "2026-12-17" },
					origin: "stated",
					ref: "i1",
					status: "suggested",
					text: "They have a job interview on Thursday.",
					type: "upcoming_event",
				},
			],
			sessions: [{ day: "2026-12-14", peopleOnly: false, text: "Thursday!" }],
		});
		expect(user).toContain("Session 1, Monday 14 December 2026:");
		expect(user).toContain("on 2026-12-17");
	});
});

describe("anticipated moments (#1087)", () => {
	const moment = (details: unknown) => ({
		importance: "medium",
		moment: details,
		origin: "inferred",
		quote: "the Monday dread with my manager",
		session: 1,
		text: "Sunday evenings tend to weigh on them, with the Monday dread at work.",
		type: "anticipated_moment",
	});

	it("reads when a moment comes round", () => {
		const parsed = parseExtractionReply(
			reply([
				moment({ every: "week", on: 0, part: "evening" }),
				moment({ every: "year", on: 5 }),
			]),
			KNOWN
		);
		expect(parsed.map((p) => p.item.moment)).toEqual([
			{ every: "week", on: 0, part: "evening" },
			{ every: "year", on: 5 },
		]);
	});

	it("drops a moment that never comes round", () => {
		expect(
			parseExtractionReply(
				reply([
					moment(undefined),
					moment({ every: "week" }),
					moment({ every: "fortnight", on: 1 }),
				]),
				KNOWN
			)
		).toEqual([]);
	});

	it("gives no recurrence to an item that is not a moment", () => {
		const [parsed] = parseExtractionReply(
			reply([{ ...moment({ every: "week", on: 0 }), type: "fact" }]),
			KNOWN
		);
		expect(parsed?.item.moment).toBeUndefined();
	});

	it("shows the model when each kept moment comes round", () => {
		const { system, user } = buildExtractionPrompt({
			doNotRecord: [],
			known: [
				{
					moment: { every: "week", on: 0, part: "evening" },
					origin: "inferred",
					ref: "i1",
					status: "suggested",
					text: "Sunday evenings tend to weigh on them.",
					type: "anticipated_moment",
				},
			],
			sessions: [{ day: "2026-12-13", peopleOnly: false, text: "Sunday." }],
		});
		expect(system).toContain("anticipated_moment");
		expect(user).toContain("comes round: every week, on 0, evening");
	});
});
