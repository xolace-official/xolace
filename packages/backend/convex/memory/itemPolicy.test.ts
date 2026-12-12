/**
 * The extraction policy (#1078, spec #1073): what a session may teach memory,
 * whatever the model proposed. Each fixture is a reply a model could give;
 * the policy is the last word on what is kept.
 */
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

describe("which sessions teach memory", () => {
	it("keeps nothing from a crisis session", () => {
		expect(admitItems([item()], { ...VENT, crisis: true }, [])).toEqual([]);
	});

	it("keeps only people from an elevated Talk, without their words", () => {
		const person = item({
			quote: "My sister Ama is visiting next week",
			text: "Their sister is Ama.",
			type: "person",
		});
		const kept = admitItems(
			[item(), person],
			{ ...VENT, peopleOnly: true },
			[]
		);
		expect(kept).toEqual([{ ...person, quote: undefined }]);
	});

	it("keeps a stated item whose quote is what they said", () => {
		expect(admitItems([item()], VENT, [])).toEqual([item()]);
	});
});

describe("evidence", () => {
	it("makes a stated item whose quote they never said a guess, without the quote", () => {
		const kept = admitItems(
			[item({ quote: "I love running marathons" })],
			VENT,
			[]
		);
		expect(kept).toEqual([item({ origin: "inferred", quote: undefined })]);
	});

	it("matches a quote across case, spacing and punctuation", () => {
		const kept = admitItems(
			[item({ quote: "i ALWAYS go for a walk  when work gets loud!" })],
			VENT,
			[]
		);
		expect(kept[0]?.origin).toBe("stated");
	});
});

describe("other people", () => {
	it("keeps a person by relation and first name", () => {
		const person = item({
			quote: "My sister Ama is visiting",
			text: "Their sister is Ama.",
			type: "person",
		});
		expect(admitItems([person], VENT, [])).toEqual([person]);
	});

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

	it("keeps a person whose quote gives a relation and first name", () => {
		const quote = "Auntie Ama visits me on Sundays";
		const person = item({
			quote,
			text: "Their auntie is Ama.",
			type: "person",
		});
		expect(admitItems([person], { ...VENT, text: quote }, [])).toEqual([
			person,
		]);
	});

	it("drops a person whose quote puts a surname after a relation", () => {
		const quote = "Auntie Ama Mensah visits me on Sundays";
		const person = item({
			quote,
			text: "Their auntie is Ama.",
			type: "person",
		});
		expect(admitItems([person], { ...VENT, text: quote }, [])).toEqual([]);
	});

	it("drops a fact whose surname follows a relation at its start", () => {
		const text = "Auntie Ama Mensah visits on Sundays.";
		const fact = item({
			origin: "inferred",
			quote: undefined,
			text,
			type: "fact",
		});
		expect(admitItems([fact], VENT, [])).toEqual([]);
	});

	it("keeps a fact about a place with a two-word name", () => {
		const source = { ...VENT, text: "I moved to New York last spring" };
		const fact = item({
			quote: "I moved to New York last spring",
			text: "They moved to New York last spring.",
			type: "fact",
		});
		expect(admitItems([fact], source, [])).toEqual([fact]);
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

	it.each([
		"Their interview is on 12/03/2027.",
		"Their interview is on 2027-03-12.",
		"Their birthday is 31.12.1990.",
		"They moved on 29/02/2024.",
		"They wake at 06:30.",
		"They are 34 and started a new job in 2026.",
	])("keeps dates, times and small numbers: %s", (text) => {
		const fact = item({
			origin: "inferred",
			quote: undefined,
			text,
			type: "fact",
		});
		expect(admitItems([fact], VENT, [])).toEqual([fact]);
	});
});

describe("health", () => {
	it("keeps a health specific they stated", () => {
		const meds = item({
			quote: "my doctor put me on sertraline",
			text: "They take sertraline.",
			type: "fact",
		});
		expect(admitItems([meds], VENT, [])).toEqual([meds]);
	});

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

	it("keeps an inferred feeling, which is no health specific", () => {
		const feeling = item({
			origin: "inferred",
			quote: undefined,
			text: "Work often leaves them drained.",
			type: "fact",
		});
		expect(admitItems([feeling], VENT, [])).toEqual([feeling]);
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

	it("matches the forgotten words in the quote too", () => {
		expect(admitItems([item()], VENT, ["the walks"])).toEqual([]);
	});

	it("keeps what only shares some of the forgotten words", () => {
		expect(
			admitItems([item()], VENT, ["my sister's walks at the gym"])
		).toEqual([item()]);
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

	it("keeps a tool they said helped", () => {
		expect(admitItems([walk()], VENT, [])).toEqual([walk()]);
	});

	it("keeps no tool they never said helped: a guess is not a tool", () => {
		expect(
			admitItems([walk({ origin: "inferred", quote: undefined })], VENT, [])
		).toEqual([]);
		// Nor one whose quote they never said, which makes it a guess.
		expect(admitItems([walk({ quote: "running saves me" })], VENT, [])).toEqual(
			[]
		);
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

describe("upcoming events (#1084)", () => {
	const TOLD: SessionSource = {
		crisis: false,
		day: "2026-12-14",
		peopleOnly: false,
		text: "My interview is Thursday and I'm a mess. It's a year since dad died on March 3rd, it still hurts.",
	};
	const interview = (overrides: Partial<ProposedItem> = {}): ProposedItem =>
		item({
			event: { date: "2026-12-17" },
			quote: "My interview is Thursday",
			text: "They have a job interview on Thursday 17 December.",
			type: "upcoming_event",
			...overrides,
		});
	const anniversary = item({
		event: { date: "2026-03-03", recurs: "yearly" },
		quote: "It's a year since dad died on March 3rd",
		text: "Their dad died on 3 March; the day comes round each year.",
		type: "upcoming_event",
	});

	it("keeps a dated event they stated, with its date", () => {
		expect(admitItems([interview(), anniversary], TOLD, [])).toEqual([
			interview(),
			anniversary,
		]);
	});

	it("keeps no event without a day on the calendar", () => {
		const kept = admitItems(
			[
				interview({ event: undefined }),
				interview({ event: { date: "2026-02-30" } }),
				interview({ event: { date: "Thursday" } }),
			],
			TOLD,
			[]
		);
		expect(kept).toEqual([]);
	});

	it("keeps no event Xolace only guessed at", () => {
		expect(
			admitItems([interview({ quote: "my exam is on Thursday" })], TOLD, [])
		).toEqual([]);
		expect(
			admitItems(
				[interview({ origin: "inferred", quote: undefined })],
				TOLD,
				[]
			)
		).toEqual([]);
	});

	it("keeps no one-off event already past on the day they told it", () => {
		expect(
			admitItems([interview({ event: { date: "2026-12-10" } })], TOLD, [])
		).toEqual([]);
	});

	it("keeps an event from an elevated Talk, without their words", () => {
		expect(
			admitItems([interview()], { ...TOLD, peopleOnly: true }, [])
		).toEqual([{ ...interview(), quote: undefined }]);
	});

	it("keeps no event on the do-not-record list", () => {
		expect(admitItems([interview()], TOLD, ["interview"])).toEqual([]);
	});

	it("gives a date only to an upcoming event", () => {
		const [fact] = admitItems(
			[item({ event: { date: "2026-12-17" } })],
			TOLD,
			[]
		);
		expect(fact?.event).toBeUndefined();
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

	it("keeps a recurring hard time with when it comes round and their words", () => {
		expect(admitItems([sundays()], SUNDAYS, [])).toEqual([sundays()]);
	});

	it("is always Xolace's guess, even when the model calls it stated", () => {
		const [kept] = admitItems([sundays({ origin: "stated" })], SUNDAYS, []);
		expect(kept).toEqual(sundays());
	});

	it("keeps no moment without a recurrence it can check in on", () => {
		const kept = admitItems(
			[
				sundays({ moment: undefined }),
				sundays({ moment: { every: "week", on: 9 } }),
			],
			SUNDAYS,
			[]
		);
		expect(kept).toEqual([]);
	});

	it("never infers a sensitive date: a loss, a breakup, an anniversary", () => {
		const kept = admitItems(
			[
				sundays({
					quote: "My ex left on a Sunday",
					text: "Sundays bring back the breakup with their ex.",
				}),
				sundays({
					moment: { every: "year", on: 3 },
					quote: undefined,
					text: "March is hard for them since their dad died.",
				}),
				sundays({
					moment: { every: "month", on: 14 },
					quote: undefined,
					text: "The anniversary of the split comes round on the 14th.",
				}),
			],
			SUNDAYS,
			[]
		);
		expect(kept).toEqual([]);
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

	it.each([
		"Sunday evenings, the Monday dread with my manager",
		"Rent week, when the landlord texts",
		"Exam season comes round every May",
		"Mum is gone for the weekend, so Sundays are quiet",
	])("keeps an ordinary recurrence: %j", (quote) => {
		expect(isSensitiveDate(quote)).toBe(false);
	});

	it("never guesses at their health", () => {
		const kept = admitItems(
			[
				sundays({
					quote: "Sunday evenings since my diagnosis are the worst",
					text: "Sunday evenings have been hard since their diagnosis.",
				}),
			],
			SUNDAYS,
			[]
		);
		expect(kept).toEqual([]);
	});

	it("keeps no date and nothing from an elevated Talk", () => {
		const [kept] = admitItems(
			[sundays({ event: { date: "2026-12-20" } })],
			SUNDAYS,
			[]
		);
		expect(kept?.event).toBeUndefined();
		expect(
			admitItems([sundays()], { ...SUNDAYS, peopleOnly: true }, [])
		).toEqual([]);
	});

	it("keeps a moment only on a moment, and nothing on their do-not-record list", () => {
		const [fact] = admitItems(
			[item({ moment: { every: "week", on: 0 } })],
			VENT,
			[]
		);
		expect(fact?.moment).toBeUndefined();
		expect(admitItems([sundays()], SUNDAYS, ["my manager"])).toEqual([]);
	});
});
