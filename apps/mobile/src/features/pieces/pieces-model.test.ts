import { describe, expect, it } from "vitest";
import {
	canDraft,
	canMake,
	draftChipLabel,
	draftNotice,
	isBusy,
	newPieceJoined,
	notice,
	priceLine,
	priceToSend,
} from "./pieces-model";

describe("priceLine: the price before generate (100 credits a minute)", () => {
	it("waits for the balance", () => {
		expect(priceLine(60, undefined)).toEqual({ kind: "loading" });
	});

	it("names the price and what the maker has", () => {
		expect(priceLine(60, 1200)).toEqual({
			kind: "price",
			text: "100 credits · you have 1,200",
		});
		expect(priceLine(30, 50)).toEqual({
			kind: "price",
			text: "50 credits · you have 50",
		});
	});

	it("short: the price, what's missing, a length they can afford to pick, and where to get credits", () => {
		expect(priceLine(180, 120)).toEqual({
			getCredits: "Get credits",
			kind: "short",
			missing: "You need 180 more credits",
			price: "300 credits · you have 120",
			shorter: { lengthS: 60, text: "or make a 1 min piece (100)" },
		});
	});

	it("paused (#1003): one line for every length, before the balance loads too", () => {
		const paused = {
			kind: "paused",
			text: "Making pieces is paused for now. Your credits are untouched.",
		};
		for (const lengthS of [30, 60, 120, 180]) {
			expect(priceLine(lengthS, 20, null, true)).toEqual(paused);
		}
		expect(priceLine(60, undefined, null, true)).toEqual(paused);
		expect(priceLine(60, 1200, null, false).kind).toBe("price");
	});

	it("short of even the shortest: no shorter offer", () => {
		expect(priceLine(30, 20)).toEqual({
			getCredits: "Get credits",
			kind: "short",
			missing: "You need 30 more credits",
			price: "50 credits · you have 20",
			shorter: null,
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

	it("with lyrics written, or blank ones switched off (#1000)", () => {
		expect(canMake({ ...ready, lyrics: "a line", lyricsOn: true })).toBe(true);
		expect(canMake({ ...ready, lyrics: "", lyricsOn: false })).toBe(true);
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

	const offline = {
		kind: "unreachable",
		text: "You're offline. You can make this when you're back.",
	};
	const cantReach = {
		kind: "unreachable",
		text: "Can't reach Xolace right now. You can make this when it's back.",
	};

	it("the price line says why, offline only when the device is", () => {
		expect(priceLine(60, 1200, null, false, "offline")).toEqual(offline);
		expect(priceLine(60, 1200, null, false, "cant_reach")).toEqual(cantReach);
		expect(priceLine(60, 1200, null, false, "reachable").kind).toBe("price");
	});

	it("says so before a pause, a short balance or a balance still loading", () => {
		expect(priceLine(60, 1200, null, true, "offline")).toEqual(offline);
		expect(priceLine(180, 20, null, false, "offline")).toEqual(offline);
		expect(priceLine(60, undefined, null, false, "cant_reach")).toEqual(
			cantReach
		);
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
		[
			{ outcome: "busy" as const },
			"One piece at a time. This one's on its way.",
		],
		[
			{ outcome: "short" as const, price: 300, total: 120 },
			"You need 180 more credits",
		],
		[
			{ outcome: "priceChanged" as const, price: 120 },
			"The price is now 120 credits. Tap again to make it.",
		],
		[
			{ outcome: "refused" as const },
			"I can't make a piece from these words. Change anything you like and try again. Nothing was charged.",
		],
		[
			{ outcome: "paused" as const },
			"Making pieces is paused for now. Your credits are untouched.",
		],
		[
			{ outcome: "stale" as const },
			"That took too long to reach Xolace, so nothing was made or charged. Tap again to make it.",
		],
		// The care sheet speaks for a crisis (#999), not a line.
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
	it("is the app's own price until the server quotes another", () => {
		expect(priceToSend(60, null)).toBe(100);
	});

	it("is the server's quote on a retry at that length, so 'tap again' can start it", () => {
		expect(priceToSend(60, { lengthS: 60, price: 120 })).toBe(120);
	});

	it("ignores a quote for another length", () => {
		expect(priceToSend(30, { lengthS: 60, price: 120 })).toBe(50);
	});
});

describe("a quoted price is the one shown and checked", () => {
	const quoted = { lengthS: 60, price: 120 };

	it("shows the quote for its length, so the line matches what a tap holds", () => {
		expect(priceLine(60, 1200, quoted)).toEqual({
			kind: "price",
			text: "120 credits · you have 1,200",
		});
		expect(priceLine(30, 1200, quoted)).toEqual({
			kind: "price",
			text: "50 credits · you have 1,200",
		});
	});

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
	it("says a refused draft changed nothing, so the maker can edit and retry", () => {
		expect(draftNotice({ outcome: "refused" })).toBe(
			"I can't write lyrics for these words. Change anything you like and try again."
		);
	});

	it("says nothing for a draft, or a crisis the care sheet answers", () => {
		expect(draftNotice({ outcome: "drafted" })).toBeNull();
		expect(draftNotice({ outcome: "crisis" })).toBeNull();
	});
});

describe("newPieceJoined: the thread scrolls up to a new piece", () => {
	it("when the newest card was asked for after the one before", () => {
		expect(newPieceJoined(1000, 2000)).toBe(true);
	});

	it("not on the first load, nor while the thread hasn't changed", () => {
		expect(newPieceJoined(undefined, 2000)).toBe(false);
		expect(newPieceJoined(2000, 2000)).toBe(false);
	});

	it("not when the newest card is cleared or deleted", () => {
		expect(newPieceJoined(2000, 1000)).toBe(false);
		expect(newPieceJoined(2000, undefined)).toBe(false);
	});
});

describe("draftChipLabel: the Draft for me chip (#1000)", () => {
	it("reads Draft for me until it's tapped", () => {
		expect(draftChipLabel({ drafting: false, draftingLyrics: false })).toBe(
			"Draft for me"
		);
	});

	it("says what's on its way: lyrics, or just drafting", () => {
		expect(draftChipLabel({ drafting: true, draftingLyrics: true })).toBe(
			"Drafting lyrics…"
		);
		expect(draftChipLabel({ drafting: true, draftingLyrics: false })).toBe(
			"Drafting…"
		);
	});
});
