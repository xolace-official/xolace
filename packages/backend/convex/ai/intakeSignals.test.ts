import { describe, expect, it } from "vitest";
import { shapeIntakeSignals } from "./intakeSignals";

describe("shapeIntakeSignals", () => {
	it("drops emotionAwareness when it's prefer_not_to_say, not as a placeholder", () => {
		const result = shapeIntakeSignals({
			disclosureStyle: "all_at_once",
			emotionAwareness: "prefer_not_to_say",
		});
		expect(result).toEqual({ disclosureStyle: "all_at_once" });
		expect(result).not.toHaveProperty("emotionAwareness");
	});

	it("passes emotionAwareness alone when disclosureStyle was never told", () => {
		expect(
			shapeIntakeSignals({ emotionAwareness: "know_but_no_words" })
		).toEqual({ emotionAwareness: "know_but_no_words" });
	});

	it("returns null when the row carries no usable signal, so defaults apply", () => {
		expect(shapeIntakeSignals({})).toBeNull();
		expect(
			shapeIntakeSignals({ emotionAwareness: "prefer_not_to_say" })
		).toBeNull();
	});
});
