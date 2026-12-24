import { describe, expect, it } from "vitest";
import { ANSWERS } from "@/features/vent/dev/fixtures";
import { afterBurn, ceilingMs } from "@/features/vent/vent-model";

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

describe("afterBurn", () => {
	it("keeps crisis as a reply, so its line stays", () => {
		const crisis = ANSWERS.crisis.reply?.words ?? "";
		expect(afterBurn(server({ isCrisis: true, words: crisis }))).toMatchObject({
			crisis: true,
			stage: "heard",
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
