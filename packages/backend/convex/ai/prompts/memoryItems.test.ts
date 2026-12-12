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
		expect(prompt.user).toMatch(/Session 2 \(people only\)/);
	});

	it("shows what is already kept, by ref, and the do-not-record list", () => {
		expect(prompt.user).toContain("i1");
		expect(prompt.user).toContain("declined");
		expect(prompt.user).toContain("my ex");
	});
});
