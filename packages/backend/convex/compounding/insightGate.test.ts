import { describe, expect, it } from "vitest";
import {
	type CitableSession,
	gateInsight,
	type InsightDraft,
} from "./insightGate";

const SENSITIVE_OR_CLINICAL = /sensitive|clinical/;

const DAY = 86_400_000;
const T = Date.UTC(2026, 9, 1);

const s = (
	id: string,
	daysAgo: number,
	sessionDomains: CitableSession["domains"],
	over: Partial<CitableSession> = {}
): CitableSession => ({
	at: T - daysAgo * DAY,
	checkedIn: false,
	domains: sessionDomains,
	id,
	lighter: false,
	...over,
});

const sessions = new Map(
	[
		s("a", 60, ["work"]),
		s("b", 45, ["health"]),
		s("c", 30, ["money"]),
		s("d", 20, ["work"], { checkedIn: true, lighter: true }),
		s("e", 10, ["work"], { checkedIn: true }),
		s("f", 2, ["work"]),
		s("h", 4, ["work"]),
		s("g", 70, ["love"]),
		s("i", 50, ["love"]),
	].map((x) => [x.id, x])
);
const domains = new Map([
	["work", { baseline: 66, steadiness: 48 }],
	["health", { baseline: 61, steadiness: 55 }],
	["money", { baseline: 64, steadiness: 72 }],
	["love", { baseline: 70, steadiness: 70 }],
] as const);

const evidence = { domains, sessions };

const THREAD =
	"Work, sleep and money feel like three problems. In every heavy session across all three, the same thing is there: being behind. It's one weight, showing up in three places.";

const draft = (over: Partial<InsightDraft> = {}): InsightDraft => ({
	citedSessionIds: ["a", "b", "c"],
	direction: "none",
	domains: ["work", "health", "money"],
	kind: "thread",
	text: THREAD,
	...over,
});

const reason = (d: InsightDraft) => {
	const r = gateInsight(d, evidence);
	return r.ok ? null : r.reason;
};

describe("gateInsight", () => {
	it("refuses a session that isn't citable (burned, missing, someone else's)", () => {
		expect(reason(draft({ citedSessionIds: ["a", "b", "zzz"] }))).toMatch(
			"can't be cited"
		);
	});

	it.each([
		"Work, sleep and money all got heavier right after the nights the addiction came back up this autumn.",
		"Your sleep symptoms show up in work and money sessions too, which looks like one disorder, not three.",
	])("refuses sensitive or clinical words: %s", (text) => {
		expect(reason(draft({ text }))).toMatch(SENSITIVE_OR_CLINICAL);
	});
});
