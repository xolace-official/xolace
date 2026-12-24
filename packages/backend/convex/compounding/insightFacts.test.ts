import { describe, expect, it } from "vitest";
import { type FactSession, rawMaterial } from "./insightFacts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 9);
const when = (at: number) => `${Math.round((NOW - at) / DAY)}d ago`;

const s = (
	id: string,
	daysAgo: number,
	domains: FactSession["domains"],
	over: Partial<FactSession> = {}
): FactSession => ({
	alsoAbout: [],
	at: NOW - daysAgo * DAY,
	checkIn: null,
	domains,
	good: false,
	id,
	intensity: 6,
	moodAfter: null,
	text: `text ${id}`,
	theirWords: [],
	...over,
});

const run = (
	sessions: FactSession[],
	neighbours: Record<string, string[]> = {}
) => {
	const queried: string[] = [];
	const search = (text: string) => {
		queried.push(text);
		return Promise.resolve(neighbours[text.replace("text ", "")] ?? []);
	};
	return rawMaterial(sessions, { now: NOW, search, when }).then((m) => ({
		...m,
		queried,
	}));
};

describe("rawMaterial", () => {
	it("never sends a crisis session's text to search", async () => {
		const m = await run([
			s("c1", 30, ["work"], { intensity: 9, text: null }),
			s("w1", 20, ["work"], { intensity: 8 }),
		]);
		expect(m.queried).toEqual(["text w1"]);
	});
});
