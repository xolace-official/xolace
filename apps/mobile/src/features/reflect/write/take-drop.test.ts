import { describe, expect, it } from "vitest";
import {
	dropAt,
	firstTake,
	stepTake,
	type Take,
	type TakeInput,
} from "./take-drop";

const BEFORE = "I wrote this.";
const idle = (live: boolean): TakeInput => ({
	listening: false,
	live,
	takeN: 0,
	text: BEFORE,
});

function run(inputs: TakeInput[]): Take[] {
	const [first, ...rest] = inputs as [TakeInput, ...TakeInput[]];
	const takes = [firstTake(first)];
	for (const input of rest) {
		takes.push(stepTake(takes.at(-1) as Take, input));
	}
	return takes;
}

describe("an on-device take (free, or a Plus fallback)", () => {
	const live = true;
	const takes = run([
		idle(live),
		{ listening: true, live, takeN: 0, text: BEFORE },
		{ listening: true, live, takeN: 0, text: `${BEFORE} I feel` },
		{ listening: true, live, takeN: 0, text: `${BEFORE} I feel tired` },
		{ listening: false, live, takeN: 0, text: `${BEFORE} I feel tired` },
		{ listening: false, live, takeN: 1, text: `${BEFORE} I feel tired` },
	]);

	it("doesn't drop the words again once it's kept", () => {
		const kept = takes.at(-1) as Take;
		expect(kept.dropping).toBe(false);
		expect(dropAt(kept, `${BEFORE} I feel tired`)).toBe(-1);
	});
});
