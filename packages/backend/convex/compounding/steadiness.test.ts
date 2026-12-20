import { describe, expect, it } from "vitest";
import {
	CLASSIFIER_MODEL,
	CLASSIFIER_VERSION,
} from "../ai/providers/anthropic";
import { domainOf } from "../lib/understandingVocab";
import { must } from "../test/must.helpers";
import {
	INTENSITY_OFFSET,
	readingsFromSession,
	type SessionEvidence,
} from "./readings";
import { computeSteadiness, type Reading } from "./steadiness";

const CLAUDE_MODEL_ID = /^claude-([a-z]+)-(\d+)-(\d+)/;
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 8, 12);

const session = (o: Partial<SessionEvidence> = {}): SessionEvidence => ({
	at: NOW,
	confirmationState: "confirmed",
	followUps: [],
	intensity: 1,
	primaryEmotion: "anxiety",
	thematicTags: ["work"],
	...o,
});

const r = (o: Partial<Reading>): Reading => ({
	at: NOW,
	domain: "work",
	source: "session",
	value: 50,
	weight: 1,
	...o,
});

const compute = (readings: Reading[], timezone = "UTC") =>
	computeSteadiness(readings, { now: NOW, timezone });

describe("domainOf", () => {
	it("homes, texture, sensitive, legacy and off-list tags", () => {
		expect(domainOf("burnout")).toBe("work");
		expect(domainOf("isolation")).toBe("belonging");
		expect(domainOf("loss")).toBeNull();
		expect(domainOf("abuse")).toBeNull();
		expect(domainOf("direction")).toBe("purpose");
		expect(domainOf("self-awareness")).toBe("self");
		expect(domainOf("trust")).toBeNull();
		expect(domainOf("constructor")).toBeNull();
	});
});

describe("readingsFromSession", () => {
	it("gives each domain one full reading; texture, sensitive and off-list give none", () => {
		const out = readingsFromSession(
			session({
				thematicTags: ["work", "studies", "family", "loss", "abuse", "trust"],
			})
		);
		expect(out.map((x) => x.domain).sort()).toEqual(["family", "work"]);
	});

	it("floors joy- and love-family readings at 75 (valence guard)", () => {
		expect(
			readingsFromSession(session({ intensity: 9, primaryEmotion: "joy" }))[0]
				.value
		).toBe(75);
		expect(
			readingsFromSession(
				session({ intensity: 9, primaryEmotion: "relief" })
			)[0].value
		).toBe(75);
		expect(
			readingsFromSession(session({ intensity: 9, primaryEmotion: "love" }))[0]
				.value
		).toBe(75);
		expect(
			readingsFromSession(session({ intensity: 2, primaryEmotion: "joy" }))[0]
				.value
		).toBeCloseTo(88.9, 1);
		expect(
			readingsFromSession(session({ intensity: 9, primaryEmotion: "anger" }))[0]
				.value
		).toBeCloseTo(11.1, 1);
	});

	it("stands the guard down when a heavy secondary feeling came with it", () => {
		const love9 = (secondaryEmotion?: string) =>
			readingsFromSession(
				session({ intensity: 9, primaryEmotion: "love", secondaryEmotion })
			)[0].value;
		expect(love9("grief")).toBeCloseTo(11.1, 1);
		expect(love9("hopelessness")).toBeCloseTo(11.1, 1);
		expect(love9("heartbreak")).toBeCloseTo(11.1, 1);
		expect(love9("despair")).toBeCloseTo(11.1, 1);
		expect(love9("dread")).toBeCloseTo(11.1, 1);
		expect(love9("resentment")).toBeCloseTo(11.1, 1);
		expect(love9("longing")).toBe(75);
		expect(love9("excitement")).toBe(75);
		expect(love9("joy")).toBe(75);
		expect(love9("confusion")).toBe(75);
		expect(love9(undefined)).toBe(75);
	});

	it("reads a shifted classifier on the reference scale via its offset, guard after", () => {
		expect(
			readingsFromSession(session({ intensity: 5, intensityOffset: 1 }))[0]
				.value
		).toBeCloseTo(66.67, 1);
		expect(readingsFromSession(session({ intensity: 4 }))[0].value).toBeCloseTo(
			66.67,
			1
		);
		expect(
			readingsFromSession(
				session({ intensity: 10, intensityOffset: -1, primaryEmotion: "joy" })
			)[0].value
		).toBe(75);
	});

	it("every shipped classifier version has a recorded intensity offset (release gate)", () => {
		expect(INTENSITY_OFFSET).toHaveProperty([CLASSIFIER_VERSION]);
		expect(INTENSITY_OFFSET["classifier-v1-haiku-4.5"]).toBe(0);
	});

	it("the classifier version names its model, so a model swap can't skip the version bump (#533)", () => {
		expect(
			CLASSIFIER_MODEL,
			"model id format changed; update this check"
		).toMatch(CLAUDE_MODEL_ID);
		const [, family, major, minor] = must(
			CLASSIFIER_MODEL.match(CLAUDE_MODEL_ID),
			"a Claude model id"
		);
		expect(CLASSIFIER_VERSION).toMatch(
			new RegExp(`^classifier-v\\d+-${family}-${major}\\.${minor}$`)
		);
	});

	it("adds a mood reading on the session's date, relative and capped", () => {
		const lighter = readingsFromSession(
			session({ intensity: 1, postSessionMood: "lighter" })
		);
		expect(lighter.map((x) => [x.source, x.value, x.at])).toEqual([
			["session", 100, NOW],
			["mood", 100, NOW],
		]);
		const heavier = readingsFromSession(
			session({ intensity: 10, postSessionMood: "heavier" })
		);
		expect(heavier[1].value).toBe(0);
		const same = readingsFromSession(
			session({ intensity: 4, postSessionMood: "same" })
		);
		expect(same[1].value).toBeCloseTo(same[0].value);
	});

	it("gives no mood reading for unsure or no answer", () => {
		expect(
			readingsFromSession(session({ postSessionMood: "unsure" }))
		).toHaveLength(1);
		expect(
			readingsFromSession(session({ postSessionMood: undefined }))
		).toHaveLength(1);
	});

	it("adds follow-up readings dated the day answered", () => {
		const answered = NOW + 3 * DAY;
		const out = readingsFromSession(
			session({
				followUps: [
					{ at: answered, response: "lighter" },
					{ at: answered, response: "processed" },
					{ at: answered, response: "still_here" },
					{ at: answered, response: "heavier" },
					{ at: answered, response: "dismissed" },
					{ at: answered, response: "vent" },
				],
				intensity: 7,
			})
		).filter((x) => x.source === "follow_up");
		expect(out.map((x) => Math.round(x.value))).toEqual([53, 63, 33, 13]);
		expect(out.every((x) => x.at === answered)).toBe(true);
	});

	it("halves the weight of every reading from an unconfirmed mirror", () => {
		for (const confirmationState of [
			"gave_up",
			"abandoned",
			undefined,
		] as const) {
			const out = readingsFromSession(
				session({
					confirmationState,
					followUps: [{ at: NOW, response: "heavier" }],
					postSessionMood: "lighter",
				})
			);
			expect(out.map((x) => x.weight)).toEqual([0.5, 0.5, 0.5]);
		}
		expect(
			readingsFromSession(session({ confirmationState: "refined" }))[0].weight
		).toBe(1);
	});
});

describe("computeSteadiness", () => {
	it("decay-weights steadiness at a 21-day half-life and the usual at 90, lately excluded (20)", () => {
		const days = [0, 1, 2, 3, 4].map((d) => NOW - (21 + d) * DAY);
		const old = days.map((at) => r({ at, value: 0 }));
		const recent = [r({ at: NOW, value: 100 })];
		const [work] = compute([...old, ...recent]).domains;
		const w21 = days.reduce((s, at) => s + 2 ** (-(NOW - at) / (21 * DAY)), 0);
		expect(work.state).toBe("settled");
		expect(work.steadiness).toBeCloseTo(100 / (1 + w21), 6);
		expect(work.baseline).toBe(0);
		const older = [...old, r({ at: NOW - 30 * DAY, value: 100 })];
		const w = 2 ** (-5 / 90);
		const ws = days.reduce(
			(s, at) => s + 2 ** (-(NOW - 25 * DAY - at) / (90 * DAY)),
			0
		);
		expect(compute(older).domains[0].baseline).toBeCloseTo(
			(100 * w) / (w + ws),
			6
		);
		expect(work.evidenceWeight).toBeCloseTo(1 + w21, 6);
	});

	it("warming: no number, until session readings land on 3 distinct days", () => {
		const sameNight = [0, 1, 2, 3].map((h) => r({ at: NOW - h * 3_600_000 }));
		const [work] = compute(sameNight).domains;
		expect(work).toMatchObject({
			baseline: null,
			sessionDays: 1,
			state: "warming",
			steadiness: null,
		});
	});

	it("self-reports never open a domain", () => {
		const readings = [
			r({ at: NOW - 2 * DAY }),
			r({ at: NOW - DAY, source: "follow_up" }),
			r({ at: NOW, source: "mood" }),
		];
		expect(compute(readings).domains[0]).toMatchObject({
			sessionDays: 1,
			state: "warming",
		});
	});

	it("unlocked at 3 distinct days: steadiness shows, baseline does not", () => {
		const [work] = compute(
			[0, 1, 2].map((d) => r({ at: NOW - d * DAY }))
		).domains;
		expect(work.state).toBe("unlocked");
		expect(work.steadiness).toBeCloseTo(50, 9);
		expect(work.baseline).toBeNull();
	});

	it("cuts days in the person's timezone", () => {
		const late = Date.UTC(2026, 9, 7, 23, 30);
		const readings = [
			r({ at: late }),
			r({ at: late + 3_600_000 }),
			r({ at: NOW - 5 * DAY }),
		];
		expect(compute(readings, "UTC").domains[0].sessionDays).toBe(3);
		expect(compute(readings, "America/New_York").domains[0].sessionDays).toBe(
			2
		);
	});

	it("settles only with the first reading ≥21 days old and ≥5 distinct days", () => {
		const fiveDaysRecent = [0, 1, 2, 3, 4].map((d) => r({ at: NOW - d * DAY }));
		expect(compute(fiveDaysRecent).domains[0].state).toBe("unlocked");
		const fourDaysOld = [0, 1, 2, 21].map((d) => r({ at: NOW - d * DAY }));
		expect(compute(fourDaysOld).domains[0].state).toBe("unlocked");
		const settled = [0, 1, 2, 3, 21].map((d) => r({ at: NOW - d * DAY }));
		expect(compute(settled).domains[0]).toMatchObject({ state: "settled" });
		expect(compute(settled).domains[0].baseline).toBeCloseTo(50, 9);
	});

	it("silence holds the last value and marks the domain quiet after 30 days", () => {
		const readings = [0, 1, 2].map((d) =>
			r({ at: NOW - (40 + d) * DAY, value: 30 + d * 10 })
		);
		const [later] = computeSteadiness(readings, {
			now: NOW + 200 * DAY,
			timezone: "UTC",
		}).domains;
		const [then] = computeSteadiness(readings, {
			now: NOW - 39 * DAY,
			timezone: "UTC",
		}).domains;
		expect(later.steadiness).toBeCloseTo(
			must(then.steadiness, "the earlier steadiness"),
			9
		);
		expect(later.state).toBe("unlocked");
		expect(later.quiet).toBe(true);
		expect(then.quiet).toBe(false);
		expect(later.lastReadingAt).toBe(NOW - 40 * DAY);
	});

	it("ignores readings after now (replay for 7 days ago)", () => {
		const readings = [
			r({ at: NOW - 10 * DAY }),
			r({ at: NOW + DAY, value: 0 }),
		];
		const [work] = compute(readings).domains;
		expect(work.readings).toHaveLength(1);
		expect(work.raw.steadiness).toBeCloseTo(50, 9);
	});

	it("overall is the equal-weight mean of unlocked domains, at 2 or more", () => {
		const days = (domain: Reading["domain"], value: number, n = 3) =>
			Array.from({ length: n }, (_, d) =>
				r({ at: NOW - d * DAY, domain, value })
			);
		expect(
			compute([...days("work", 40), ...days("family", 90, 1)]).overall
		).toBeNull();
		const both = compute([
			...days("work", 40, 6),
			...days("family", 90),
			...days("money", 0, 1),
		]);
		expect(both.overall).toBeCloseTo(65, 9);
	});

	it("overall leaves quiet domains out, but holds when every one is quiet (22)", () => {
		const days = (domain: Reading["domain"], value: number, agoDays: number) =>
			[0, 1, 2].map((d) => r({ at: NOW - (agoDays + d) * DAY, domain, value }));
		const oldMoney = compute([
			...days("work", 40, 0),
			...days("family", 80, 0),
			...days("money", 0, 150),
		]);
		expect(oldMoney.overall).toBeCloseTo(60, 9);
		expect(
			compute([...days("work", 40, 0), ...days("money", 0, 150)]).overall
		).toBeCloseTo(40, 9);
		expect(
			compute([...days("work", 40, 100), ...days("money", 0, 150)]).overall
		).toBeCloseTo(20, 9);
	});

	it("a recorded unlock holds while readings remain, never before it was recorded (21)", () => {
		const twoDays = [r({ at: NOW - 40 * DAY }), r({ at: NOW - DAY })];
		const unlocked = [{ at: NOW - 50 * DAY, domain: "work" as const }];
		expect(compute(twoDays).domains[0].state).toBe("warming");
		const [held] = computeSteadiness(twoDays, {
			now: NOW,
			timezone: "UTC",
			unlocked,
		}).domains;
		expect(held).toMatchObject({ state: "unlocked", steadiness: 50 });
		expect(
			computeSteadiness(twoDays, {
				now: NOW,
				timezone: "UTC",
				unlocked: [{ at: NOW + 1, domain: "work" }],
			}).domains[0].state
		).toBe("warming");
		expect(
			computeSteadiness(twoDays, { now: NOW, timezone: "UTC", unlocked })
				.domains[0].baseline
		).toBeNull();
	});
});
