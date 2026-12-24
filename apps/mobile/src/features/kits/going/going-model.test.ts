import { describe, expect, it } from "vitest";
import { goingLines } from "./going-model";

describe("how a kit of theirs is going", () => {
	it.each([
		[{}, ["Fewer than 5 people have added it so far"]],
		[
			{ addedBand: 5, helpedTenths: 7 },
			["5+ people have added it", "About 7 in 10 who tried it say it helped"],
		],
		[
			{ addedBand: 60, remixedBand: 5 },
			["About 60 people have added it", "Remixed by 5+"],
		],
		[
			{ addedBand: 1230, remixedBand: 60 },
			["About 1230 people have added it", "Remixed by about 60"],
		],
	])("says %j as %j", (numbers, lines) => {
		expect(goingLines(numbers)).toEqual(lines);
	});
});
