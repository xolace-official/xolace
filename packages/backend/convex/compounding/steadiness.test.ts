import { describe, expect, it } from "vitest";
import {
	CLASSIFIER_MODEL,
	CLASSIFIER_VERSION,
} from "../ai/providers/anthropic";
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
});
