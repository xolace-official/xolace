import { describe, expect, it } from "vitest";
import {
	chosenOf,
	type RememberItem,
} from "@/features/remember/remember-model";

const item = (over: Partial<RememberItem> = {}): RememberItem => ({
	correctable: true,
	group: "people",
	id: "i1" as RememberItem["id"],
	mark: "told",
	text: "Their brother Kofi lives in Accra.",
	waiting: false,
	...over,
});

describe("chosenOf", () => {
	const ids = ["a", "b", "c"] as RememberItem["id"][];

	it("keeps the preview's items in order, without the ones they unticked", () => {
		expect(
			chosenOf(
				ids.map((id) => item({ id })),
				new Set([ids[1] as RememberItem["id"]])
			)
		).toEqual(["a", "c"]);
	});
});
