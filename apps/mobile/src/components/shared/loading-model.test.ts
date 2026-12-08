import { describe, expect, it } from "vitest";
import {
	type CantLoadSpeech,
	cantLoadStart,
	cantLoadStep,
} from "./loading-model";

/** Runs readings in order and lists the steps that spoke. */
function speaks(readings: { stalled: boolean; focused: boolean }[]): number[] {
	let speech: CantLoadSpeech = cantLoadStart;
	const spoke: number[] = [];
	readings.forEach((reading, i) => {
		const step = cantLoadStep(speech, reading);
		speech = step.next;
		if (step.announce) {
			spoke.push(i);
		}
	});
	return spoke;
}

const placeholder = { focused: true, stalled: false };
const message = { focused: true, stalled: true };

describe("cantLoadStep", () => {
	it("speaks once, however often the connection drops before the data lands", () => {
		expect(
			speaks([placeholder, message, placeholder, message, placeholder, message])
		).toEqual([1]);
	});
});
