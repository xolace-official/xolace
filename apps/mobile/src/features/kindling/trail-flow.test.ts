import { describe, expect, it } from "vitest";
import { effectiveStates, type TrailView } from "./kindling-model";
import {
	commitStep,
	NO_LOCAL,
	skipFailed,
	skipStep,
	tendStep,
} from "./trail-flow";

const ids = ["a", "b", "c", "d"];
const view = {
	id: "k",
	states: ["done", "wait", "wait", "wait"],
	twigs: ids.map((id) => ({ id })),
} as unknown as TrailView;

describe("Not for me and its Undo (§8)", () => {
	it("leaving (blur, unmount, background) still sends the skip", () => {
		const s = commitStep(skipStep(NO_LOCAL, "b").local, "left");
		expect(s.skip).toBe("b");
		expect(s.moveOn).toBe(false);
	});

	it("a refused skip puts the twig back", () => {
		const sent = commitStep(skipStep(NO_LOCAL, "b").local, "closed");
		expect(effectiveStates(view, skipFailed(sent.local, "b").local)[1]).toBe(
			"wait"
		);
	});
});

describe("I did this", () => {
	it("tends and sends at once", () => {
		const s = tendStep(NO_LOCAL, "c", false);
		expect(s.tend).toBe("c");
		expect(effectiveStates(view, s.local)[2]).toBe("done");
	});
});
