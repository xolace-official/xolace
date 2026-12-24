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

	it("shows what is already kept, by ref, and the do-not-record list", () => {
		expect(prompt.user).toContain("i1");
		expect(prompt.user).toContain("declined");
		expect(prompt.user).toContain("my ex");
	});
});
