import { describe, expect, it } from "vitest";
import { LATEST_RELEASE } from "@/lib/release-notes";
import {
	RATINGS_FRESH,
	type RatingsRecord,
	type ReleaseRan,
} from "@/store/ratings-slice";
import { isHelpRoute, type OpenInput, planOpen } from "./ratings-model";

const NOW = Date.parse("2027-01-10T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => NOW - ms;
const SHIPPED = Date.parse("2026-12-01T09:00:00Z");
const RAN: ReleaseRan = { at: SHIPPED, id: LATEST_RELEASE.id };

const SEEN: RatingsRecord = { ...RATINGS_FRESH, seen: [LATEST_RELEASE.id] };

const RELEASE_WAITING: RatingsRecord = {
	...RATINGS_FRESH,
	firstAsked: true,
	lightSession: true,
	seen: [],
};

const input = (
	record: Partial<RatingsRecord>,
	cardWaiting = false,
	firstRun = false
): OpenInput => ({
	cardWaiting,
	firstRun,
	now: NOW,
	record: { ...SEEN, ...record },
	release: RAN,
});

describe("planOpen: never while hurting", () => {
	it.each([
		["much heavier 47 h ago", { heavyAt: ago(47 * HOUR) }, false],
		["a heavier follow-up still open", { heavierFollowUp: true }, true],
		["Help 6 days ago", { helpAt: ago(6 * DAY) }, false],
	])("the first ask waits: %s", (_, record, cardWaiting) => {
		expect(
			planOpen(input({ lightSession: true, ...record }, cardWaiting))
		).toMatchObject({ rate: false, whatsNew: false });
	});
});

describe("planOpen: a release waiting while hurting", () => {
	it("What's New still shows, without the rating screen", () => {
		expect(
			planOpen(input({ ...RELEASE_WAITING, heavyAt: ago(HOUR) }))
		).toMatchObject({ rate: false, whatsNew: true });
	});
});

describe("crisis help routes", () => {
	it("knows the crisis help routes", () => {
		expect(isHelpRoute("/crisis-resources")).toBe(true);
		expect(isHelpRoute("/crisis-resources/call")).toBe(true);
		expect(isHelpRoute("/crisis")).toBe(false);
	});
});
