import { describe, expect, it } from "vitest";
import { ANSWERS } from "@/features/vent/dev/fixtures";
import {
	afterBurn,
	ceilingMs,
	ceilingPlan,
	displayWords,
} from "@/features/vent/vent-model";

const server = (
	over: Partial<Exclude<Parameters<typeof afterBurn>[0], "error">>
) => ({
	audioUrl: null,
	capReached: false,
	isCrisis: false,
	words: null,
	...over,
});

describe("ceilingMs", () => {
	it("lets a free vent go at 120 s and a Plus one at 150 s", () => {
		expect(ceilingMs("free")).toBe(120_000);
		expect(ceilingMs("plus")).toBe(150_000);
		expect(ceilingMs("loading")).toBe(150_000);
	});
});

describe("displayWords", () => {
	it("is nothing when only tags or nothing came back", () => {
		expect(displayWords("[sighs]")).toBeNull();
		expect(displayWords(null)).toBeNull();
	});
});

describe("afterBurn", () => {
	it("keeps crisis as a reply, so its line stays", () => {
		const crisis = ANSWERS.crisis.reply?.words ?? "";
		expect(afterBurn(server({ isCrisis: true, words: crisis }))).toMatchObject({
			crisis: true,
			stage: "heard",
		});
	});

	it("goes to Gone. on the daily cap, and says so", () => {
		expect(afterBurn(server({ capReached: true }))).toEqual({
			capReached: true,
			stage: "gone",
		});
	});

	it("burns anyway on a failure or a near-silent take", () => {
		expect(afterBurn("error")).toEqual({ capReached: false, stage: "gone" });
		expect(afterBurn(server({}))).toEqual({ capReached: false, stage: "gone" });
		expect(afterBurn(server({ words: "[sighs]" }))).toEqual({
			capReached: false,
			stage: "gone",
		});
	});
});

describe("ceilingPlan", () => {
	const LAST_TEN_SECONDS_MS = 10_000;

	it("changes the line 10 s before the ceiling, then lets go at it", () => {
		expect(ceilingPlan(120_000, 30_000)).toEqual({
			releaseIn: 90_000,
			soonIn: 80_000,
			soonNow: false,
		});
	});

	it("is already in the last 10 s when a take starts near the end", () => {
		expect(ceilingPlan(120_000, 115_000)).toEqual({
			releaseIn: 5000,
			soonIn: null,
			soonNow: true,
		});
	});

	it("lets go at once past the ceiling (Plus lapsed mid-take)", () => {
		expect(ceilingPlan(120_000, 130_000).releaseIn).toBe(0);
		expect(ceilingPlan(120_000, 120_000 - LAST_TEN_SECONDS_MS).soonNow).toBe(
			true
		);
	});
});
