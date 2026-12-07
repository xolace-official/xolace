import { describe, expect, it } from "vitest";
import {
	canDraft,
	canMake,
	draftNotice,
	isBusy,
	notice,
	priceLine,
	priceToSend,
} from "./pieces-model";

describe("priceLine: the price before generate (100 credits a minute)", () => {
	it("short: the price, what's missing, a length they can afford to pick, and where to get credits", () => {
		expect(priceLine(180, 120)).toMatchObject({
			kind: "short",
			shorter: { lengthS: 60 },
		});
	});
});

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
		["short of credits", { total: 99 }],
		["a piece on its way", { busy: true }],
		["Make paused (#1003)", { paused: true }],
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

	it("drafting waits for a connection too, and for a draft on its way", () => {
		expect(canDraft({ drafting: false, reach: "reachable" })).toBe(true);
		expect(canDraft({ drafting: false, reach: "offline" })).toBe(false);
		expect(canDraft({ drafting: false, reach: "cant_reach" })).toBe(false);
		expect(canDraft({ drafting: true, reach: "reachable" })).toBe(false);
	});
});

describe("notice: what generate says when it didn't start", () => {
	it.each([
		[{ outcome: "crisis" as const }, null],
		[{ outcome: "started" as const }, null],
	])("%o", (outcome, line) => {
		expect(notice(outcome)).toBe(line);
	});
});

describe("isBusy: one piece at a time", () => {
	it("while one waits or is being made", () => {
		expect(isBusy([{ state: "ready" }, { state: "making" }])).toBe(true);
		expect(isBusy([{ state: "waiting" }])).toBe(true);
	});

	it("not once all are ready, nor before the list loads", () => {
		expect(isBusy([{ state: "ready" }])).toBe(false);
		expect(isBusy(undefined)).toBe(false);
	});
});

describe("priceToSend: the price a tap offers the server", () => {
	it("is the server's quote on a retry at that length, so 'tap again' can start it", () => {
		expect(priceToSend(60, { lengthS: 60, price: 120 })).toBe(120);
	});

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

describe("isBusy: a failed piece doesn't hold up the next (#998)", () => {
	it("lets a maker make again after a piece failed", () => {
		expect(isBusy([{ state: "failed" }, { state: "ready" }])).toBe(false);
	});

	it("nor does a refused one (#999)", () => {
		expect(isBusy([{ state: "refused" }])).toBe(false);
	});
});

describe("draftNotice: what Draft for me says when it didn't draft (#1000)", () => {
	it("says nothing for a draft, or a crisis the care sheet answers", () => {
		expect(draftNotice({ outcome: "drafted" })).toBeNull();
		expect(draftNotice({ outcome: "crisis" })).toBeNull();
	});
});
