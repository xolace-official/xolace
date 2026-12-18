import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
	chosenOf,
	confirmLabelOf,
	daysToUndo,
	declineLabelOf,
	forgottenOf,
	moreOf,
	type RememberItem,
	type RememberOverview,
	reachNoteOf,
	refusalOf,
	sectionsOf,
	topicNoteOf,
	topicPreviewOf,
} from "@/features/remember/remember-model";

const OFFLINE = /offline/;

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 12, 12);

const item = (over: Partial<RememberItem> = {}): RememberItem => ({
	correctable: true,
	group: "people",
	id: "i1" as RememberItem["id"],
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
		const id = "f1" as RememberOverview["forgotten"][number]["id"];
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
		expect(refusalOf(refused("memory_topic_refused"))).toBe("topic");
		expect(refusalOf(refused("memory_correction_never_learn"))).toBe(
			"neverLearn"
		);
	});

	it("treats anything else as a failure to save", () => {
		expect(refusalOf(new Error("offline"))).toBe("failed");
		expect(refusalOf(refused("rate_limited"))).toBe("failed");
	});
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

	it("is every item when they untick none", () => {
		expect(
			chosenOf(
				ids.map((id) => item({ id })),
				new Set()
			)
		).toEqual(ids);
	});
});

describe("confirmLabelOf", () => {
	it("says how many will go", () => {
		expect(confirmLabelOf(3)).toBe("Forget these 3");
		expect(confirmLabelOf(1)).toBe("Forget this one");
	});

	it("only keeps it from being learned when none will go", () => {
		expect(confirmLabelOf(0)).toBe("Just never learn it");
	});
});

describe("topicPreviewOf", () => {
	it("shows each item with its mark in words, in the order the preview gave", () => {
		const shown = topicPreviewOf({
			items: [
				item({
					id: "a" as RememberItem["id"],
					text: "Jamie is their ex-partner.",
				}),
				item({
					id: "b" as RememberItem["id"],
					mark: "guess",
					text: "They miss their ex's dog.",
				}),
			],
			topic: "my ex",
		});

		expect(shown).toEqual({
			items: [
				{
					id: "a",
					markLabel: "You told me",
					text: "Jamie is their ex-partner.",
				},
				{ id: "b", markLabel: "My guess", text: "They miss their ex's dog." },
			],
			topic: "my ex",
		});
	});
});

describe("topicNoteOf", () => {
	it("promises undo only when an item goes", () => {
		expect(topicNoteOf("my ex", 2)).toBe(
			"I’ll also never learn anything about “my ex” again. You can undo it for 7 days."
		);
		expect(topicNoteOf("my ex", 0)).toBe(
			"I’ll also never learn anything about “my ex” again."
		);
	});
});

describe("reachNoteOf", () => {
	it("says offline only when the device is, and nothing while Xolace can be reached", () => {
		expect(reachNoteOf("reachable")).toBeNull();
		expect(reachNoteOf("offline")).toMatch(OFFLINE);
		expect(reachNoteOf("cant_reach")).not.toMatch(OFFLINE);
		expect(reachNoteOf("cant_reach")).toBeTruthy();
	});
});

describe("moreOf", () => {
	it("offers more while the server has more pages", () => {
		expect(moreOf("CanLoadMore")).toBe("more");
	});

	it("shows a load while the next page comes", () => {
		expect(moreOf("LoadingMore")).toBe("loading");
	});

	it("offers nothing once every item is in", () => {
		expect(moreOf("Exhausted")).toBe("done");
	});
});

describe("declineLabelOf", () => {
	it("says declining an anticipated moment stops its check-ins (#1087)", () => {
		expect(declineLabelOf(item({ checksIn: true, mark: "guess" }))).toBe(
			"Don’t check in"
		);
	});

	it("is 'Not right' for any other guess, and for a build's item without the flag", () => {
		expect(declineLabelOf(item({ mark: "guess" }))).toBe("Not right");
		expect(declineLabelOf(item({ checksIn: false, mark: "guess" }))).toBe(
			"Not right"
		);
	});
});
