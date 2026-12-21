import { describe, expect, it } from "vitest";
import { NEXT_STEP } from "./copy";
import {
	FIXTURE_NEXT_STEP,
	FIXTURE_NEXT_STEP_KIT,
} from "./dev/fixture-next-step";
import { ownStepOf } from "./next-step-model";

describe("the next step's message", () => {
	it("says a kit tool comes from a kit they added, not what's helped before", () => {
		expect(ownStepOf("heavier", false, FIXTURE_NEXT_STEP.tool).message).toBe(
			NEXT_STEP.messages.tool.heavier
		);
		expect(
			ownStepOf("still_here", false, FIXTURE_NEXT_STEP_KIT.tool).message
		).toBe(NEXT_STEP.messages.kitTool.still);
	});
});
