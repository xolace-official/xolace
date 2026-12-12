import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
	daysToUndo,
	forgottenOf,
	type RememberList,
	refusalOf,
	sectionsOf,
} from "@/features/remember/remember-model";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 12, 12);

const item = (
	over: Partial<RememberList["items"][number]> = {}
): RememberList["items"][number] => ({
	correctable: true,
	group: "people",
	id: "i1" as RememberList["items"][number]["id"],
	mark: "told",
	text: "Their brother Kofi lives in Accra.",
	waiting: false,
	...over,
});

describe("sectionsOf", () => {
	it("orders groups people, weighs, helps, goals, coming up, skipping empty ones", () => {
		const sections = sectionsOf([
			item({ group: "helps", text: "Walks help." }),
			item({ group: "people", text: "Kofi." }),
			item({ group: "coming_up", text: "Exam Friday." }),
		]);
		expect(sections.map((s) => s.title)).toEqual([
			"People",
			"What helps",
			"Coming up",
		]);
	});

	it("puts waiting guesses first within a group, in arrival order otherwise", () => {
		const [people] = sectionsOf([
			item({ text: "A" }),
			item({ mark: "guess", text: "B", waiting: true }),
			item({ text: "C" }),
		]);
		expect(people?.rows.map((r) => r.text)).toEqual(["B", "A", "C"]);
	});

	it("labels each row with its mark", () => {
		const [people] = sectionsOf([
			item({ mark: "guess", text: "G" }),
			item({ text: "T" }),
		]);
		expect(people?.rows.map((r) => r.markLabel)).toEqual([
			"My guess",
			"You told me",
		]);
	});
});

describe("forgottenOf", () => {
	it("says how many days each forget can still be undone", () => {
		const id = "f1" as RememberList["forgotten"][number]["id"];
		expect(
			forgottenOf(
				[
					{ id, purgeAt: NOW + 7 * DAY, text: "Kofi." },
					{ id, purgeAt: NOW + 3_600_000, text: "Accra." },
				],
				NOW
			).map((r) => r.daysLeft)
		).toEqual(["7 days to undo", "Gone for good tomorrow"]);
	});
});

describe("daysToUndo", () => {
	it("rounds up what is left of the window", () => {
		expect(daysToUndo(NOW + 7 * DAY, NOW)).toBe(7);
		expect(daysToUndo(NOW + 6 * DAY + 1, NOW)).toBe(7);
		expect(daysToUndo(NOW + 2 * 3_600_000, NOW)).toBe(1);
	});

	it("never goes below one while it can still be undone", () => {
		expect(daysToUndo(NOW + 1, NOW)).toBe(1);
	});
});

describe("refusalOf", () => {
	const refused = (code: string) => new ConvexError({ code, message: "x" });

	it("reads the screen's refusals by code", () => {
		expect(refusalOf(refused("memory_correction_refused"))).toBe("refused");
		expect(refusalOf(refused("memory_item_gone"))).toBe("gone");
	});

	it("treats anything else as a failure to save", () => {
		expect(refusalOf(new Error("offline"))).toBe("failed");
		expect(refusalOf(refused("rate_limited"))).toBe("failed");
	});
});
