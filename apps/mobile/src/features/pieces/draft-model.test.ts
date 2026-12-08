import { describe, expect, it } from "vitest";
import {
	draftChoices,
	draftedField,
	draftTarget,
	lyricsForDraft,
	withDraft,
} from "./draft-model";
import { NO_WORDS, type PlanSections, type Words } from "./words-model";

/** An empty composer: an instrumental, the 1 min default. */
const EMPTY: Words = NO_WORDS;

/** A plan the Sections sheet kept (#1001): its lines are the plan's. */
const PLAN: PlanSections = {
	sections: [{ lines: "Slow rain", name: "Verse", styles: [], weight: 1 }],
	styles: [],
};

describe("draftTarget: what Draft for me drafts (#1000)", () => {
	const sung = { ...EMPTY, lyricsOn: true };

	it("drafts lyrics whenever Lyrics is on, with a description or without one", () => {
		expect(draftTarget(sung)).toBe("lyrics");
		expect(draftTarget({ ...sung, description: "   " })).toBe("lyrics");
		expect(draftTarget({ ...sung, description: "soft rain" })).toBe("lyrics");
		expect(draftTarget({ ...sung, lyrics: "my own line" })).toBe("lyrics");
	});

	it("drafts the description for an instrumental", () => {
		expect(draftTarget(EMPTY)).toBe("description");
		expect(draftTarget({ ...EMPTY, description: "soft rain" })).toBe(
			"description"
		);
		expect(draftTarget({ ...EMPTY, lyrics: "kept for later" })).toBe(
			"description"
		);
	});

	it("leaves the lines to a kept plan (#1001)", () => {
		expect(draftTarget({ ...sung, sections: PLAN })).toBe("description");
	});
});

describe("draftChoices: a menu on the Draft for me chip, or one tap", () => {
	const sung = { ...EMPTY, lyricsOn: true };
	const written = { ...sung, lyrics: "My own line\nAnd another" };

	it("offers new lyrics, finishing them or polishing the description with both written", () => {
		expect(draftChoices({ ...written, description: "soft rain" })).toEqual([
			"newLyrics",
			"finishLyrics",
			"description",
		]);
	});

	it("offers new lyrics or finishing them with no description (both write one)", () => {
		expect(draftChoices(written)).toEqual(["newLyrics", "finishLyrics"]);
		expect(draftChoices({ ...written, description: "  \n " })).toEqual([
			"newLyrics",
			"finishLyrics",
		]);
	});

	it("offers drafting lyrics or polishing the description with an empty lyrics field", () => {
		expect(draftChoices({ ...sung, description: "soft rain" })).toEqual([
			"lyrics",
			"description",
		]);
		expect(
			draftChoices({ ...sung, description: "soft rain", lyrics: " \n " })
		).toEqual(["lyrics", "description"]);
	});

	it("drafts lyrics and the description in one tap with neither written", () => {
		expect(draftChoices(sung)).toEqual(["lyrics"]);
		expect(draftChoices({ ...sung, description: "  \n " })).toEqual(["lyrics"]);
	});

	it("polishes the description in one tap for an instrumental", () => {
		expect(draftChoices(EMPTY)).toEqual(["description"]);
		expect(draftChoices({ ...EMPTY, description: "soft rain" })).toEqual([
			"description",
		]);
		expect(
			draftChoices({ ...EMPTY, description: "soft rain", lyrics: "kept" })
		).toEqual(["description"]);
	});

	it("polishes the description in one tap while a plan holds the lines (#1001)", () => {
		expect(
			draftChoices({ ...written, description: "soft rain", sections: PLAN })
		).toEqual(["description"]);
		expect(draftChoices({ ...written, sections: PLAN })).toEqual([
			"description",
		]);
	});
});

describe("draftedField: the field a pick drafts", () => {
	it("drafts the lyrics for every lyrics choice, the description for a polish", () => {
		expect(draftedField("lyrics")).toBe("lyrics");
		expect(draftedField("newLyrics")).toBe("lyrics");
		expect(draftedField("finishLyrics")).toBe("lyrics");
		expect(draftedField("description")).toBe("description");
	});
});

describe("lyricsForDraft: the lyrics a lyrics draft sends", () => {
	const written = {
		...EMPTY,
		lyrics: "  My own line\nAnd another  ",
		lyricsOn: true,
	};

	it("sends none for new lyrics, so the written ones are replaced", () => {
		expect(lyricsForDraft(written, "newLyrics")).toBeUndefined();
	});

	it("sends the written lines, trimmed, to finish them or on a single tap", () => {
		expect(lyricsForDraft(written, "finishLyrics")).toBe(
			"My own line\nAnd another"
		);
		expect(lyricsForDraft(written)).toBe("My own line\nAnd another");
	});

	it("sends none from an empty lyrics field", () => {
		expect(
			lyricsForDraft({ ...written, lyrics: " " }, "lyrics")
		).toBeUndefined();
	});
});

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

	it("fills the description too when lyrics came with one", () => {
		expect(
			withDraft(sung, "lyrics", {
				description: "drafted music",
				text: "drafted lines",
			})
		).toEqual({
			...sung,
			description: "drafted music",
			lyrics: "drafted lines",
		});
	});
});
