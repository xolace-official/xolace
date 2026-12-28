import { describe, expect, it } from "vitest";
import { MO_NOW, MOMENT_SESSION } from "./dev/moments-fixtures";
import { type MomentSession, momentOf } from "./moments-model";

const openingOf = (opening: MomentSession["opening"]) =>
	momentOf({ ...MOMENT_SESSION, opening }, MO_NOW).opening;

describe("a past reflection's opening", () => {
	it("shows a question as Xolace's, exactly as it was asked", () => {
		const text = "Home — what does it  mean to you?";
		expect(openingOf({ kind: "question", text })).toEqual({
			label: "XOLACE ASKED",
			text,
		});
	});

	it("shows an opening line as their own words, as Reflect did", () => {
		expect(openingOf({ kind: "line", text: "I miss home." })).toEqual({
			label: "YOU STARTED FROM",
			text: "You wrote: “I miss home.”",
		});
	});

	it("shows nothing for a reflection from before openings were kept", () => {
		expect(openingOf(undefined)).toBeNull();
	});
});
