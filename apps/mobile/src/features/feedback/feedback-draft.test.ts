import { describe, expect, it } from "vitest";
import { draftFor, draftKey, dropDraft, holdDraft } from "./feedback-draft";

const words = {
	kind: "bug",
	mayContact: true,
	text: "The menu froze",
} as const;

describe("feedback draft (#1067)", () => {
	it("gives the words back only to the sheet that lost them", () => {
		const composer = draftKey("/pieces/compose", undefined);
		holdDraft(composer, words);
		expect(draftFor(draftKey("/today", undefined))).toBeNull();
		expect(draftFor(draftKey("/pieces/compose", "k57"))).toBeNull();
		expect(draftFor(composer)).toEqual(words);
	});

	it("lets the words go once the sheet has them", () => {
		const key = draftKey("/today", undefined);
		holdDraft(key, words);
		dropDraft(draftKey("/elsewhere", undefined));
		expect(draftFor(key)).toEqual(words);
		dropDraft(key);
		expect(draftFor(key)).toBeNull();
	});
});
