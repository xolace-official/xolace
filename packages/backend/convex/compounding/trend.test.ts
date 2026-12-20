import { describe, expect, it } from "vitest";
import { must } from "../test/must.helpers";
import type { Reading } from "./steadiness";
import { trendFor } from "./trend";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 8, 12);

const r = (
	domain: Reading["domain"],
	daysAgo: number,
	value: number
): Reading => ({
	at: NOW - daysAgo * DAY,
	domain,
	source: "session",
	value,
	weight: 1,
});

const unlockedWeekAgo = (domain: Reading["domain"], value = 50) =>
	[8, 9, 10].map((d) => r(domain, d, value));

const trend = (readings: Reading[]) =>
	trendFor(readings, { now: NOW, timezone: "UTC" });

describe("compounding/trendFor", () => {
	it("hides a domain's chip when it was still warming 7 days ago", () => {
		const out = trend([r("work", 1, 50), r("work", 2, 50), r("work", 3, 50)]);
		expect(out.domains.get("work")).toBeUndefined();
	});

	it("hides a domain's chip in a quiet week", () => {
		const out = trend(unlockedWeekAgo("work"));
		expect(out.domains.get("work")).toBeUndefined();
	});

	it("averages per-domain deltas overall, only across domains unlocked then", () => {
		const readings = [
			...unlockedWeekAgo("work"),
			r("work", 0, 80),
			...unlockedWeekAgo("health", 60),
			r("health", 0, 40),
			r("family", 0, 0),
			r("family", 1, 0),
			r("family", 2, 0),
		];
		const out = trend(readings);
		const work = must(out.domains.get("work"), "a work trend");
		const health = must(out.domains.get("health"), "a health trend");
		expect(out.domains.has("family")).toBe(false);
		const overall = must(out.overall, "an overall trend");
		expect(Math.abs(overall - (work + health) / 2)).toBeLessThanOrEqual(0.5);
	});

	it("hides the overall chip under 2 domains unlocked then", () => {
		const out = trend([...unlockedWeekAgo("work"), r("work", 0, 80)]);
		expect(out.overall).toBeNull();
	});

	it("hides the overall chip when nothing was read this week", () => {
		const out = trend([
			...unlockedWeekAgo("work"),
			...unlockedWeekAgo("health"),
		]);
		expect(out.overall).toBeNull();
	});

	it("dates a domain's delta from its last reading when it was quiet a week ago", () => {
		const out = trend([
			r("work", 200, 40),
			r("work", 201, 40),
			r("work", 202, 40),
			r("work", 0, 80),
		]);
		expect(out.domains.get("work")).toBe(40);
		expect(out.since.get("work")).toBe(NOW - 200 * DAY);
	});

	it('keeps "vs last week" for a domain read within the month before', () => {
		const out = trend([...unlockedWeekAgo("work"), r("work", 0, 80)]);
		expect(out.since.has("work")).toBe(false);
	});

	it("dates the overall chip only when every domain read this week was quiet then", () => {
		const quiet = (domain: Reading["domain"], days: number) =>
			[days, days + 1, days + 2].map((d) => r(domain, d, 40));
		const allQuiet = trend([
			...quiet("work", 200),
			r("work", 0, 80),
			...quiet("love", 190),
			r("love", 0, 80),
		]);
		expect(allQuiet.overallSince).toBe(NOW - 190 * DAY);
		const mixed = trend([
			...quiet("work", 200),
			r("work", 0, 80),
			...unlockedWeekAgo("love"),
			r("love", 0, 80),
		]);
		expect(mixed.overallSince).toBeNull();
	});
});
