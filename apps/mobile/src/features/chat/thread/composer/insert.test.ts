import { expect, it } from "vitest";
import { insertAt, unitsIn } from "./insert";

it.each([
	["Hi", 1, 1, "H😀i", 3],
	["Hi", 0, 2, "😀", 2],
	// Further than the text goes: the field hasn't said where the cursor is yet.
	["Hi", 1_000_000, 1_000_000, "Hi😀", 4],
])(
	"puts an emoji at the cursor of %s, from %i to %i",
	(text, start, end, next, at) => {
		expect(insertAt(text, { end, start }, "😀")).toEqual({ at, text: next });
	}
);

it.each([
	["a👍🏽b", 2, "a👍🏽"],
	["🇬🇭🇳🇬", 1, "🇬🇭"],
	["👨‍👩‍👧‍👦!", 1, "👨‍👩‍👧‍👦"],
	["❤️1️⃣x", 2, "❤️1️⃣"],
	["e\u0301te\u0301", 1, "e\u0301"],
	["a\nb", 2, "a\n"],
	// Korean in its parts, as text from a Mac can be.
	["\u1112\u1161\u11ABx", 1, "\u1112\u1161\u11AB"],
	["\u1112\u1161\u11AB\u1100\u1173\u11AF", 1, "\u1112\u1161\u11AB"],
	["한글", 1, "한"],
	["น้ำx", 1, "น้ำ"],
	["नमस्ते", 3, "नमस्ते"],
	["क्षमा", 1, "क्ष"],
	["স্ত্রী", 1, "স্ত্রী"],
	["မြန်မာ", 2, "မြန်"],
	["می\u200Cخواهم", 2, "می\u200C"],
	["Hi", 9, "Hi"],
])("counts %j as SwiftUI does, up to %i", (text, characters, upTo) => {
	expect(unitsIn(text, characters)).toBe(upTo.length);
});
