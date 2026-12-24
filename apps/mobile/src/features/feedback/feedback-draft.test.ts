import { afterEach, describe, expect, it } from "vitest";
import {
	draftFor,
	draftKey,
	dropAllDrafts,
	dropSentDraft,
	holdDraft,
} from "./feedback-draft";

const words = {
	kind: "bug",
	mayContact: true,
	text: "The menu froze",
} as const;

afterEach(dropAllDrafts);

describe("feedback draft (#1067)", () => {
	it("never gives one account's words to another", () => {
		holdDraft(draftKey("user_a", "/settings", undefined), words);
		expect(draftFor(draftKey("user_b", "/settings", undefined))).toBeNull();
	});

	it("forgets words that were sent, but not newer ones", () => {
		const key = draftKey("user_a", "/today", undefined);
		holdDraft(key, { ...words, text: "The menu froze " });
		dropSentDraft(key, "The menu froze");
		expect(draftFor(key)).toBeNull();
		holdDraft(key, { ...words, text: "Something else" });
		dropSentDraft(key, "The menu froze");
		expect(draftFor(key)?.text).toBe("Something else");
	});
});
