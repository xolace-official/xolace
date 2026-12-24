import { describe, expect, it } from "vitest";
import {
	admitItems,
	isSensitiveDate,
	type ProposedItem,
	type SessionSource,
} from "./itemPolicy";

const VENT: SessionSource = {
	crisis: false,
	peopleOnly: false,
	text: "My sister Ama is visiting next week and I'm dreading it. I always go for a walk when work gets loud. Honestly I think the meds are helping, my doctor put me on sertraline.",
};

const item = (overrides: Partial<ProposedItem> = {}): ProposedItem => ({
	importance: 0.6,
	origin: "stated",
	quote: "I always go for a walk when work gets loud",
	text: "They go for a walk when work gets loud.",
	type: "preference",
	...overrides,
});

const texts = (items: ProposedItem[]) => items.map((i) => i.text);

describe("evidence", () => {
	it("makes a stated item whose quote they never said a guess, without the quote", () => {
		const kept = admitItems(
			[item({ quote: "I love running marathons" })],
			VENT,
			[]
		);
		expect(kept).toEqual([item({ origin: "inferred", quote: undefined })]);
	});
});

describe("other people", () => {
	it.each([
		["a person item", "Their sister is Ama Mensah.", "person"],
		[
			"a fact naming a relation in full",
			"Their boss John Smith is harsh.",
			"fact",
		],
	] as const)("drops %s with a surname", (_case, text, type) => {
		const source = { ...VENT, text: `${VENT.text} ${text}` };
		expect(
			admitItems([item({ quote: undefined, text, type })], source, [])
		).toEqual([]);
	});

	it("drops a person whose quote names them in full", () => {
		const source = { ...VENT, text: "my sister Ama Mensah is visiting" };
		const person = item({
			quote: "my sister Ama Mensah is visiting",
			text: "Their sister is Ama.",
			type: "person",
		});
		expect(admitItems([person], source, [])).toEqual([]);
	});
});

describe("numbers and addresses", () => {
	it.each([
		["a phone number", "Their number is 07700 900123."],
		["an international phone number", "Call them on +44 7700 900 123."],
		["a card number", "Their card is 4111-1111-1111-1111."],
		["an account number", "Their account is 12345678."],
		["an ID number", "Their passport number is 533380006."],
		["an ID shaped like a date", "Their ID is 123-45-6789."],
		["an impossible date holding a number", "Their code is 45/67/8901."],
		["a street address", "They live at 14 Elm Street."],
		["an address a walk away", "A 20 minute walk to 14 Elm Street."],
		["a postcode", "They live near SW1A 1AA."],
		["an email address", "Their email is ade@example.com."],
	])("drops %s", (_case, text) => {
		const source = { ...VENT, text };
		expect(
			admitItems(
				[item({ origin: "stated", quote: text, text, type: "fact" })],
				source,
				[]
			)
		).toEqual([]);
	});

	it("drops an item whose quote alone holds a number", () => {
		const source = { ...VENT, text: "text me on 07700900123 tonight" };
		expect(
			admitItems(
				[
					item({
						quote: "text me on 07700900123 tonight",
						text: "They like to be texted.",
					}),
				],
				source,
				[]
			)
		).toEqual([]);
	});
});

describe("health", () => {
	it.each([
		"They may have ADHD.",
		"They seem to have an anxiety disorder.",
		"They are probably on antidepressants.",
		"They might be diagnosed with depression.",
	])("drops an inferred health specific: %s", (text) => {
		expect(
			admitItems(
				[item({ origin: "inferred", quote: undefined, text, type: "fact" })],
				VENT,
				[]
			)
		).toEqual([]);
	});

	it("drops a health specific whose quote they never said", () => {
		const meds = item({
			quote: "I take lithium",
			text: "They take lithium.",
			type: "fact",
		});
		expect(admitItems([meds], VENT, [])).toEqual([]);
	});
});

describe("the do-not-record list", () => {
	it("drops an item about something they asked Xolace to forget", () => {
		const kept = admitItems(
			[
				item(),
				item({
					quote: "My sister Ama is visiting next week",
					text: "Their sister Ama is visiting next week.",
					type: "fact",
				}),
			],
			VENT,
			["my sister Ama"]
		);
		expect(texts(kept)).toEqual(["They go for a walk when work gets loud."]);
	});
});

describe("tools (#1079)", () => {
	const walk = (overrides: Partial<ProposedItem> = {}): ProposedItem =>
		item({
			text: "A walk helps them when work gets loud.",
			tool: {
				howToTell: "They feel calmer after.",
				steps: ["Step outside", "Walk for ten minutes"],
				whenToUse: "When work gets loud.",
			},
			type: "tool",
			...overrides,
		});

	it("refuses a tool whose steps hold a phone number or a full name", () => {
		const call = (step: string) =>
			walk({ tool: { steps: [step], whenToUse: "When work gets loud." } });
		expect(
			admitItems([call("Ring the helpline on 0800 123 456")], VENT, [])
		).toEqual([]);
		expect(
			admitItems([call("Call their sister Ama Mensah")], VENT, [])
		).toEqual([]);
	});

	it("keeps no tool whose moment is on the do-not-record list", () => {
		const atWork = walk({
			text: "A walk helps them.",
			tool: { steps: [], whenToUse: "When their manager shouts." },
		});
		expect(admitItems([atWork], VENT, ["my manager"])).toEqual([]);
	});
});

describe("anticipated moments (#1087)", () => {
	const SUNDAYS: SessionSource = {
		crisis: false,
		day: "2026-12-13",
		peopleOnly: false,
		text: "Sunday night again and the Monday dread with my manager is back. My ex left on a Sunday, I still can't face them. Sunday evenings since my diagnosis are the worst.",
	};
	const sundays = (overrides: Partial<ProposedItem> = {}): ProposedItem =>
		item({
			moment: { every: "week", on: 0, part: "evening" },
			origin: "inferred",
			quote: "the Monday dread with my manager",
			text: "Sunday evenings tend to weigh on them, with the Monday dread at work.",
			type: "anticipated_moment",
			...overrides,
		});

	it.each([
		"Sundays since mum's gone are so quiet",
		"Sunday nights since my ex left",
		"Fridays were our date night, before she walked out",
		"Since my wife left me, weekends are long",
		"Sundays are hard now that he is no longer with us",
		"Every month since the miscarriage",
		"Sundays since I was widowed",
	])("never infers a sensitive date said as %j", (quote) => {
		expect(isSensitiveDate(quote)).toBe(true);
		expect(
			admitItems(
				[sundays({ quote, text: "Sunday evenings weigh on them." })],
				{ ...SUNDAYS, text: `${SUNDAYS.text} ${quote}` },
				[]
			)
		).toEqual([]);
	});
});
