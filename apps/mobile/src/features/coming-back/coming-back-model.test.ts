import { describe, expect, it } from "vitest";
import {
	awayOf,
	cardFromParams,
	checkInRow,
	episodeKey,
	isCareful,
	NO_ITEMS,
	NO_OUTCOMES,
	picksFor,
	questionOf,
	rowsOf,
	shouldGreet,
	waitingOf,
	withLiveAnchor,
} from "./coming-back-model";
import { CHECK_IN } from "./copy";
import {
	FIXTURE_EVENT,
	FIXTURE_EVENT_AFTER_ANCHOR,
	FIXTURE_EVENT_BEFORE_ANCHOR,
	fixtureCard,
	fixtureItems,
	LIGHTER_DONE,
} from "./dev/fixtures";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 10, 19, 12).getTime();
const daysAgo = (n: number) => NOW - n * DAY;

describe("awayOf", () => {
	it("is the next day without a last session or under two local days", () => {
		expect(awayOf({}, NOW)).toBe("next");
		expect(awayOf({ lastSessionAt: daysAgo(1) }, NOW)).toBe("next");
	});
	it("tiers by the gap", () => {
		expect(awayOf({ lastSessionAt: daysAgo(3) }, NOW)).toBe("recent");
		expect(awayOf({ lastSessionAt: daysAgo(14) }, NOW)).toBe("away-14-30");
		expect(awayOf({ lastSessionAt: daysAgo(45) }, NOW)).toBe("away-30-90");
		expect(awayOf({ lastSessionAt: daysAgo(120) }, NOW)).toBe("away-90-plus");
	});
	it("greets the anniversary only when away", () => {
		const firstSessionAt = daysAgo(365);
		expect(awayOf({ firstSessionAt, lastSessionAt: daysAgo(5) }, NOW)).toBe(
			"anniversary"
		);
		expect(awayOf({ firstSessionAt, lastSessionAt: daysAgo(1) }, NOW)).toBe(
			"next"
		);
	});
});

describe("episodeKey", () => {
	it("is one per return when away, one per waiting set the next day", () => {
		const waiting = { card: fixtureCard(), event: FIXTURE_EVENT };
		expect(episodeKey("recent", 5, waiting)).toBe("away:5");
		expect(episodeKey("next", 5, waiting)).toBe(
			"next:fixture_card:fixture_event"
		);
		expect(episodeKey("next", 5, { card: null, event: null })).toBe("next::");
	});
});

describe("shouldGreet", () => {
	it("always greets an away tier", () => {
		expect(shouldGreet("away-30-90", NO_ITEMS)).toBe(true);
	});
	it("greets the next day only when something waits", () => {
		expect(shouldGreet("next", NO_ITEMS)).toBe(false);
		expect(shouldGreet("next", { ...NO_ITEMS, card: fixtureCard() })).toBe(
			true
		);
		expect(shouldGreet("next", { ...NO_ITEMS, event: FIXTURE_EVENT })).toBe(
			true
		);
		expect(
			shouldGreet("next", { ...NO_ITEMS, freeze: { days: 1, streak: 3 } })
		).toBe(true);
	});
});

describe("rowsOf", () => {
	it("puts an acute check-in first", () => {
		expect(rowsOf(fixtureItems({ tier: "acute" }), "greet")).toEqual([
			"ck",
			"fz",
			"pm",
		]);
	});
});

describe("waitingOf", () => {
	it("counts an answered check-in and a touched prompt as no longer waiting", () => {
		const items = fixtureItems();
		expect(waitingOf(items, NO_OUTCOMES)).toEqual({ ck: true, pm: true });
		expect(waitingOf(items, { ...LIGHTER_DONE, prompt: "read" })).toEqual({
			ck: false,
			pm: false,
		});
	});
});

describe("the check-in", () => {
	it("offers two answers when acute, four otherwise", () => {
		expect(picksFor("acute")).toEqual(["still_here", "lighter"]);
		expect(picksFor("standard")).toHaveLength(4);
	});
	it("is careful when acute or from an escalation", () => {
		expect(isCareful(fixtureCard("acute"))).toBe(true);
		expect(isCareful({ ...fixtureCard(), escalationDerived: true })).toBe(true);
		expect(isCareful(fixtureCard("elevated"))).toBe(false);
	});
	it("asks the card's own sentence, or the fallback", () => {
		expect(questionOf(fixtureCard())).toBe(fixtureCard().cardText);
		expect(questionOf({ cardText: "  " })).toBe(CHECK_IN.fallbackQuestion);
		expect(questionOf(null)).toBe(CHECK_IN.fallbackQuestion);
	});
});

describe("rows' words", () => {
	it("ticks the check-in once answered and gone", () => {
		expect(checkInRow("Tuesday", NO_OUTCOMES).done).toBe(false);
		expect(
			checkInRow("Tuesday", { ...NO_OUTCOMES, answer: "lighter" }).done
		).toBe(false);
		expect(checkInRow("Tuesday", LIGHTER_DONE).done).toBe(true);
	});
});

describe("cardFromParams", () => {
	it("builds the card from You's params", () => {
		expect(
			cardFromParams({
				cardId: "c1",
				cardText: "How is it?",
				createdAt: "1700000000000",
				escalation: "1",
				tier: "elevated",
			})
		).toEqual({
			_id: "c1",
			cardText: "How is it?",
			createdAt: 1_700_000_000_000,
			escalationDerived: true,
			shown: true,
			tier: "elevated",
		});
	});
	it("is null without an id or with an unknown tier", () => {
		expect(cardFromParams({})).toBeNull();
		expect(cardFromParams({ cardId: "c1" })).toBeNull();
		expect(
			cardFromParams({ cardId: "c1", tier: "loud" as unknown as "acute" })
		).toBeNull();
	});
});

describe("withLiveAnchor", () => {
	const before = fixtureCard("standard", FIXTURE_EVENT_BEFORE_ANCHOR);
	const after = fixtureCard("standard", FIXTURE_EVENT_AFTER_ANCHOR);

	it("asks the after question once the same card turns over at midnight", () => {
		expect(withLiveAnchor(before, after)).toEqual({
			...before,
			anchor: FIXTURE_EVENT_AFTER_ANCHOR,
		});
	});

	it("keeps the held card itself when nothing changed, or the card is gone", () => {
		expect(withLiveAnchor(before, { ...before })).toBe(before);
		expect(withLiveAnchor(before, null)).toBe(before);
		expect(withLiveAnchor(before, undefined)).toBe(before);
		expect(withLiveAnchor(null, after)).toBeNull();
	});

	it("never swaps in another card's anchor", () => {
		const other = {
			...after,
			_id: "another_card" as typeof after._id,
		};
		expect(withLiveAnchor(before, other)).toBe(before);
	});
});
