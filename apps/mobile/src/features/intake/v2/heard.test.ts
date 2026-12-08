import { describe, expect, it } from "vitest";
import {
	completeArgs,
	type Heard,
	NOTHING_HEARD,
	toggleChip,
} from "@/features/intake/v2/heard";

describe("toggleChip", () => {
	it("clears a single-select tapped again", () => {
		const once = toggleChip(NOTHING_HEARD, {
			field: "disclosureStyle",
			value: "keep_it_brief",
		});
		expect(
			toggleChip(once, { field: "disclosureStyle", value: "keep_it_brief" })
				.disclosureStyle
		).toBeUndefined();
	});

	it("holds weighing-on at three by dropping the oldest", () => {
		const heard: Heard = { weighingOn: ["work", "family", "money"] };
		expect(
			toggleChip(heard, { field: "weighingOn", value: "health" }).weighingOn
		).toEqual(["family", "money", "health"]);
	});
});

describe("completeArgs", () => {
	it("sends the name and only the fields that were heard", () => {
		expect(
			completeArgs("Quiet Ember", { intent: "feel_less_alone", weighingOn: [] })
		).toEqual({ displayName: "Quiet Ember", intent: "feel_less_alone" });
	});
});
