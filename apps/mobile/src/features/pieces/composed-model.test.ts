import { describe, expect, it } from "vitest";
import {
	afterDraft,
	afterDrafted,
	composedOf,
	NO_PROVENANCE,
} from "./composed-model";
import { NO_WORDS, type Words } from "./words-model";

const typed = (over: Partial<Words>): Words => ({ ...NO_WORDS, ...over });

describe("composedOf: what piece_started may say of the words (#1011)", () => {
	it("never carries words: only booleans", () => {
		const p = afterDraft(NO_PROVENANCE, "description", "secret words");
		for (const value of Object.values(
			composedOf(p, typed({ description: "other words" }))
		)) {
			expect(typeof value).toBe("boolean");
		}
	});
});

describe("afterDrafted: where Draft for me's words came from (#1000)", () => {
	it("measures both fields from the draft when lyrics came with a description", () => {
		const p = afterDrafted(NO_PROVENANCE, "lyrics", {
			description: " drafted music ",
			text: "drafted lines",
		});
		expect(p).toEqual({
			...NO_PROVENANCE,
			description: "drafted music",
			lyrics: "drafted lines",
			lyricsDrafted: true,
		});
		expect(
			composedOf(
				p,
				typed({
					description: "drafted music",
					lyrics: "drafted lines",
					lyricsOn: true,
				})
			)
		).toMatchObject({
			editedDescription: false,
			editedLyrics: false,
			lyricsDrafted: true,
		});
	});

	it("leaves the description alone when only lyrics were drafted", () => {
		expect(
			afterDrafted({ ...NO_PROVENANCE, description: "mine" }, "lyrics", {
				text: "drafted lines",
			})
		).toEqual({
			...NO_PROVENANCE,
			description: "mine",
			lyrics: "drafted lines",
			lyricsDrafted: true,
		});
	});
});
