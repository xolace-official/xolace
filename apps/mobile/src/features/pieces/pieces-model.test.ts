import { describe, expect, it } from "vitest";
import { canMake, draftNotice, priceToSend } from "./pieces-model";

describe("canMake", () => {
	const ready = {
		busy: false,
		description: "rain on a window",
		lengthS: 60,
		sending: false,
		total: 100,
	};

	it("with words, the price covered, nothing being made and no tap in flight", () => {
		expect(canMake(ready)).toBe(true);
	});

	it.each([
		["no words", { description: "   " }],
		["too many words", { description: "a".repeat(1001) }],
		["short of credits", { total: 99 }],
		["balance loading", { total: undefined }],
		["a piece on its way", { busy: true }],
		["a tap in flight", { sending: true }],
		["Make paused (#1003)", { paused: true }],
		["Lyrics on with none written (#1000)", { lyrics: "  ", lyricsOn: true }],
		["too many lyrics (#1000)", { lyrics: "a".repeat(3001), lyricsOn: true }],
		["a draft on its way (#1000)", { drafting: true }],
	])("not with %s", (_, change) => {
		expect(canMake({ ...ready, ...change })).toBe(false);
	});
});

describe("without a connection (#1009)", () => {
	const ready = {
		busy: false,
		description: "rain on a window",
		lengthS: 60,
		sending: false,
		total: 100,
	};

	it("generate is off offline and when Xolace can't be reached", () => {
		expect(canMake({ ...ready, reach: "reachable" })).toBe(true);
		expect(canMake({ ...ready, reach: "offline" })).toBe(false);
		expect(canMake({ ...ready, reach: "cant_reach" })).toBe(false);
	});
});

describe("priceToSend: the price a tap offers the server", () => {
	it("ignores a quote for another length", () => {
		expect(priceToSend(30, { lengthS: 60, price: 120 })).toBe(50);
	});
});

describe("a quoted price is the one shown and checked", () => {
	const quoted = { lengthS: 60, price: 120 };

	it("checks the balance against the quote", () => {
		const draft = {
			busy: false,
			description: "rain on a window",
			lengthS: 60,
			sending: false,
			total: 110,
		};
		expect(canMake(draft)).toBe(true);
		expect(canMake({ ...draft, quoted })).toBe(false);
	});
});

describe("draftNotice: what Draft for me says when it didn't draft (#1000)", () => {
	it("says nothing for a draft, or a crisis the care sheet answers", () => {
		expect(draftNotice({ outcome: "drafted" })).toBeNull();
		expect(draftNotice({ outcome: "crisis" })).toBeNull();
	});
});
