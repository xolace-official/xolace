import { describe, expect, it } from "vitest";
import { withDraft } from "./draft-model";
import { NO_WORDS, type Words } from "./words-model";

/** An empty composer: an instrumental, the 1 min default. */
const EMPTY: Words = NO_WORDS;

describe("withDraft: a draft in the composer (#1000)", () => {
	const sung = { ...EMPTY, lyrics: "my line", lyricsOn: true };

	it("puts the draft in the field it drafted, leaving the rest", () => {
		expect(
			withDraft({ ...sung, description: "soft rain" }, "lyrics", {
				text: "drafted lines",
			})
		).toEqual({ ...sung, description: "soft rain", lyrics: "drafted lines" });
		expect(withDraft(EMPTY, "description", { text: "drafted music" })).toEqual({
			...EMPTY,
			description: "drafted music",
		});
	});
});
