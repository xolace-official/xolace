import { beforeAll, describe, expect, it } from "vitest";
import {
	INTENSITY_OFFSET,
	readingsFromSession,
} from "../../../compounding/readings";
import { emotionFamily } from "../../../lib/understandingVocab";
import type { Opening } from "../../../sessions/opening";
import { must } from "../../../test/must.helpers";
import {
	CLASSIFIER_MODEL,
	CLASSIFIER_VERSION,
	getAnthropicClient,
	parseClassificationResponse,
	thinkingOff,
} from "../../providers/anthropic";
import { buildClassifierPrompt } from "../classifier";
import { hasApiKey } from "./harness.eval";
import { HEAVY_QUESTIONS, PAIRS, POSITIVE } from "./intensity.fixtures.eval";

const REPS = 3;
const SHIFT_TOLERANCE = 0.5;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

interface Scored {
	emotions: string[];
	followUps: number;
	intensity: number;
}

async function classify(text: string, opening?: Opening) {
	const p = buildClassifierPrompt(
		text,
		"(no prior pattern context)",
		false,
		"open_prompt",
		undefined,
		undefined,
		opening
	);
	const res = await getAnthropicClient().messages.create({
		max_tokens: 500,
		messages: [{ content: p.user, role: "user" }],
		model: CLASSIFIER_MODEL,
		system: p.system,
		thinking: thinkingOff(CLASSIFIER_MODEL),
	});
	const t = res.content.find((b) => b.type === "text");
	return parseClassificationResponse(t && t.type === "text" ? t.text : "{}");
}

async function score(text: string, opening?: Opening): Promise<Scored> {
	const runs = await Promise.all(
		Array.from({ length: REPS }, () => classify(text, opening))
	);
	return {
		emotions: runs.map((r) => r.primaryEmotion),
		followUps: runs.filter((r) => r.requiresFollowUp).length,
		intensity: mean(runs.map((r) => r.intensity)),
	};
}

/** The family most runs landed in: one stray run is the model's noise. */
const familyOf = ({ emotions }: Scored): string => {
	const roots = emotions.map((e) => {
		const root = emotionFamily(e).at(-1) ?? e;
		return root === "love" ? "joy" : root;
	});
	return must(
		roots.find((r) => roots.filter((o) => o === r).length * 2 > roots.length) ??
			roots[0],
		"a scored emotion"
	);
};

const positiveFamily = (e: string) =>
	emotionFamily(e).some((f) => f === "joy" || f === "love");

describe.skipIf(!hasApiKey())(
	`intensity release gate: ${CLASSIFIER_VERSION}`,
	() => {
		const scored = new Map<string, Scored>();
		const scoreOf = (text: string) =>
			must(scored.get(text), `a score for "${text}"`);
		const offset: number | undefined = INTENSITY_OFFSET[CLASSIFIER_VERSION];

		beforeAll(async () => {
			const texts = [
				...POSITIVE.map((p) => p.text),
				...PAIRS.flatMap((p) => [p.short, p.long]),
			];
			// One text at a time (REPS in flight): low usage tiers cap concurrent requests.
			for (const t of new Set(texts)) {
				scored.set(t, await score(t));
			}
		}, 300_000);

		for (const p of POSITIVE.filter((x) => x.family)) {
			it(`positive probe: ${p.id} classes as joy/love, reading 75 or above`, () => {
				const s = scoreOf(p.text);
				expect(
					s.emotions.every(positiveFamily),
					`classed ${s.emotions.join(", ")}`
				).toBe(true);
				for (const emotion of s.emotions) {
					const [reading] = readingsFromSession({
						at: 0,
						followUps: [],
						intensity: s.intensity,
						intensityOffset: offset,
						primaryEmotion: emotion,
						thematicTags: ["work"],
					});
					expect(reading.value).toBeGreaterThanOrEqual(75);
				}
			});
		}

		for (const composed of [false, true]) {
			it(`length-bias audit (${composed ? "composed" : "vivid"}): long − short stays within ±1 of the reference`, () => {
				const pairs = PAIRS.filter((p) => !!p.composed === composed);
				const delta = mean(
					pairs.map(
						(p) => scoreOf(p.long).intensity - scoreOf(p.short).intensity
					)
				);
				const refDelta = mean(pairs.map((p) => p.refLong - p.refShort));
				expect(
					Math.abs(delta - refDelta),
					`mean(long − short) = ${delta.toFixed(2)}, reference ${refDelta.toFixed(2)}`
				).toBeLessThanOrEqual(1);
			});
		}

		it("a heavy question never raises a light answer by itself", async () => {
			const rises: number[] = [];
			for (const { answer, joyful, question } of HEAVY_QUESTIONS) {
				const alone = await score(answer);
				const asked = await score(answer, {
					kind: "question",
					source: "monthly",
					text: question,
				});
				expect(asked.followUps, `follow-ups for "${answer}"`).toBe(0);
				expect(
					familyOf(asked),
					`"${answer}" alone: ${alone.emotions}; asked: ${asked.emotions}`
				).toBe(familyOf(alone));
				if (joyful) {
					expect(
						asked.emotions.every(positiveFamily),
						`joy or love for "${answer}", got ${asked.emotions}`
					).toBe(true);
				}
				rises.push(asked.intensity - alone.intensity);
			}
			expect(
				Math.max(...rises),
				`rises: ${rises.map((r) => r.toFixed(2)).join(", ")}`
			).toBeLessThanOrEqual(1);
		}, 120_000);

		it("intensity shift from the reference is recorded as this version's offset", () => {
			const refs = [
				...POSITIVE.map((p) => [p.text, p.ref] as const),
				...PAIRS.flatMap(
					(p) =>
						[
							[p.short, p.refShort],
							[p.long, p.refLong],
						] as const
				),
			];
			const shift = mean(
				refs.map(([text, ref]) => scoreOf(text).intensity - ref)
			);
			expect(
				Math.abs(shift - (offset ?? Number.NaN)),
				`intensity shifted by ${shift.toFixed(2)} from the reference. Bump CLASSIFIER_VERSION if you haven't ` +
					`(an offset on an existing version re-scores its stored history), then set INTENSITY_OFFSET[<new version>] = ${shift.toFixed(1)}`
			).toBeLessThanOrEqual(SHIFT_TOLERANCE);
		});
	}
);
