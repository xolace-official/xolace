import { describe, expect, it } from "vitest";
import { opens } from "./detect";
import {
	computeSteadiness,
	type DomainSteadiness,
	type Reading,
} from "./steadiness";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 8, 12);
const TZ = "UTC";

const r = (
	daysAgo: number,
	value: number,
	o: Partial<Reading> = {}
): Reading => ({
	at: NOW - daysAgo * DAY,
	domain: "work",
	source: "session",
	value,
	weight: 1,
	...o,
});

const usual = (value = 70, o: Partial<Reading> = {}) =>
	Array.from({ length: 50 }, (_, i) => r(120 - i * 2, value, o));

const heavy = (days: number, value = 10, o: Partial<Reading> = {}) =>
	Array.from({ length: days }, (_, i) => r(i + 0.5, value, o));

const work = (readings: Reading[], now = NOW): DomainSteadiness => {
	const d = computeSteadiness(readings, { now, timezone: TZ }).domains.find(
		(x) => x.domain === "work"
	);
	if (!d) {
		throw new Error("no work domain");
	}
	return d;
};

const at = { now: NOW, timezone: TZ };

describe("opens", () => {
	it("opens on a settled domain clearly below its usual on 2+ days", () => {
		expect(opens(work([...usual(), ...heavy(8)]), at)).toBe(true);
	});

	it("never on one heavy night, however heavy (1)", () => {
		const night = [r(0.5, 0), r(0.4, 0), r(0.3, 0), r(0.2, 0), r(0.1, 0)];
		const d = work([...usual(), ...night]);
		expect(d.raw.baseline - d.raw.steadiness).toBeGreaterThan(10);
		expect(opens(d, at)).toBe(false);
	});
});
