import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
	isMissingMoment,
	itemsOf,
	type MomentRow,
	momentOf,
	reflectSeed,
} from "@/features/you/moments/moments-model";

const NOW = new Date(2026, 10, 18, 16, 0);
const at = (day: number, h = 21, m = 12, year = 2026, month = 10) =>
	new Date(year, month, day, h, m).getTime();

const row = (over: Partial<MomentRow> = {}): MomentRow => ({
	_id: "s1",
	createdAt: at(18),
	entryType: "open_prompt",
	granularLabel: "overwhelm",
	mirrorText: "You're not behind — you're tired.",
	pathChosen: "solo",
	primaryEmotion: "stress",
	toneUsed: "poetic",
	...over,
});

describe("itemsOf", () => {
	it("puts a day's label before each run, and counts cards only", () => {
		const items = itemsOf(
			[
				row({ _id: "a", createdAt: at(18) }),
				row({ _id: "b", createdAt: at(18, 9) }),
				row({ _id: "c", createdAt: at(16) }),
			],
			NOW
		);
		expect(items.map((i) => i.id)).toEqual([
			"when-Today",
			"a",
			"b",
			"when-Monday",
			"c",
		]);
		expect(
			items.flatMap((i) => (i.kind === "moment" ? [i.index] : []))
		).toEqual([0, 1, 2]);
	});
});

describe("momentOf", () => {
	it("hides what you said on a talk, whose thread shows instead", () => {
		const m = momentOf(
			{ ...row({ entryType: "talk" }), rawInput: "hello" },
			NOW
		);
		expect(m.said).toBeNull();
		expect(m.meta).toBe("9:12 pm · talk");
	});

	it("copes with a session that has no mirror, input or feeling", () => {
		const m = momentOf(
			{
				...row({ granularLabel: null, pathChosen: null, primaryEmotion: null }),
				mirrorText: null,
				rawInput: null,
				toneUsed: null,
			},
			NOW
		);
		expect(m).toMatchObject({
			meta: "9:12 pm",
			mirror: null,
			said: null,
			tone: null,
			words: ["reflection"],
		});
	});
});

describe("reflectSeed", () => {
	it("has nothing to seed from a talk or an empty moment", () => {
		expect(reflectSeed(null)).toBeNull();
		expect(reflectSeed("   ")).toBeNull();
	});
});

describe("isMissingMoment", () => {
	it("is gone when the session was deleted or isn't yours", () => {
		expect(
			isMissingMoment(new ConvexError({ code: "session_not_found" }))
		).toBe(true);
		expect(
			isMissingMoment(new ConvexError({ code: "session_forbidden" }))
		).toBe(true);
	});

	it("is gone when the link's id isn't a session's", () => {
		expect(
			isMissingMoment(
				new Error(
					"[CONVEX Q(sessions:getSessionDetails)] ArgumentValidationError: Value does not match validator."
				)
			)
		).toBe(true);
	});

	it("rethrows anything else", () => {
		expect(isMissingMoment(new ConvexError({ code: "unauthenticated" }))).toBe(
			false
		);
		expect(isMissingMoment(new Error("Server Error"))).toBe(false);
		expect(isMissingMoment("boom")).toBe(false);
	});
});
