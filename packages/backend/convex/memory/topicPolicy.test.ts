import { describe, expect, it } from "vitest";
import { admitItems } from "./itemPolicy";
import { coversTopic, topicOf, topicPhrase } from "./topicPolicy";

describe("a topic in their words", () => {
	it("keeps what they asked about, without the asking", () => {
		expect(topicPhrase("Forget what I said about my ex")).toBe("my ex");
		expect(topicPhrase("  please forget everything about my job  ")).toBe(
			"my job"
		);
		expect(topicPhrase("all the stuff I told you about Kofi.")).toBe("Kofi");
		expect(topicPhrase("my sister's wedding")).toBe("my sister's wedding");
	});

	it("is nothing when they named nothing", () => {
		expect(topicPhrase("forget everything I said")).toBe("");
		expect(topicPhrase("   ")).toBe("");
	});
});

describe("the topic a forget keeps", () => {
	it("is what they named, when it has words a do-not-record entry can block by", () => {
		expect(topicOf("Forget what I said about my ex")).toBe("my ex");
	});

	it("is nothing when what they named is only small words, which would block nothing", () => {
		expect(topicOf("forget him")).toBe("");
		expect(topicOf("everything about it")).toBe("");
	});

	it("is nothing when they wrote more than a topic", () => {
		expect(topicOf(`my ex ${"and more ".repeat(20)}`)).toBe("");
	});
});

describe("what a topic covers", () => {
	const item = (text: string, quote?: string) => ({ quote, text });

	it("is every item that mentions all its words, in any form", () => {
		expect(coversTopic(item("Jamie is their ex-partner."), "my ex")).toBe(true);
		expect(
			coversTopic(item("They miss their ex's dog.", "I miss my ex's dog"), "ex")
		).toBe(true);
		expect(coversTopic(item("Long walks help them settle."), "my walk")).toBe(
			true
		);
		expect(
			coversTopic(item("Their sister lives in Leeds."), "my sister's wedding")
		).toBe(false);
	});

	it("reads their quote as well as Xolace's sentence", () => {
		expect(
			coversTopic(
				item("They feel stuck at work.", "my boss at the bakery yells"),
				"the bakery"
			)
		).toBe(true);
	});

	it("covers nothing when it names nothing", () => {
		expect(coversTopic(item("Anything at all."), "")).toBe(false);
		expect(coversTopic(item("They said a lot."), "what I said")).toBe(false);
	});

	it("covers what its do-not-record entry keeps from being learned again", () => {
		const proposed = [
			{
				importance: 0.5,
				origin: "stated" as const,
				quote: "my ex Jamie texted",
				text: "Their ex Jamie texted them.",
				type: "person" as const,
			},
			{
				importance: 0.5,
				origin: "stated" as const,
				quote: "I went running",
				text: "They went running.",
				type: "fact" as const,
			},
		];
		const source = {
			crisis: false,
			peopleOnly: false,
			text: "my ex Jamie texted. I went running.",
		};
		const kept = admitItems(proposed, source, [topicPhrase("my ex")]);
		expect(kept.map((k) => k.text)).toEqual(["They went running."]);
		expect(proposed.map((p) => coversTopic(p, "my ex"))).toEqual([true, false]);
	});
});
