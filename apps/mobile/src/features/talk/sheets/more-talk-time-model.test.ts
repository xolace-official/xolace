import { describe, expect, it } from "vitest";
import { moreTalkTime } from "./more-talk-time-model";

describe("the More talk time sheet (#967)", () => {
	it("offers a free user Plus, with its monthly talk minutes", () => {
		expect(moreTalkTime("free")).toEqual({
			done: "Not now",
			offers: [
				{
					cta: "See Xolace+",
					kind: "plus",
					line: "30 talk minutes every month, plus everything else",
					title: "Xolace+",
				},
			],
			sub: "You're out of talk time for now. Your free minutes refill on the 1st.",
			title: "More talk time",
		});
	});

	it("never offers Plus to a Plus user out of credits", () => {
		const sheet = moreTalkTime("plus");
		expect(sheet.offers).toEqual([]);
		expect(sheet.sub).toBe(
			"You've used this month's 30 talk minutes. They refill on the 1st."
		);
		expect(sheet.done).toBe("OK");
	});

	it("offers nothing while Plus is still loading", () => {
		const sheet = moreTalkTime("loading");
		expect(sheet.offers).toEqual([]);
		expect(sheet.sub).toBe(
			"You're out of talk time for now. It refills on the 1st."
		);
	});
});
