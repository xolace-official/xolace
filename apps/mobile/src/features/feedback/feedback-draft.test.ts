import { afterEach, expect, it } from "vitest";
import { dropAllWords, holdWords, wordsFor } from "@/lib/kept-words";
import { dropSentDraft } from "./feedback-draft";

const KEY = "user_a|feedback";
const words = {
	kind: "bug",
	mayContact: true,
	text: "The menu froze ",
} as const;

afterEach(dropAllWords);

it("forgets words that were sent, but not newer ones (#1067)", () => {
	holdWords(KEY, words);
	dropSentDraft(KEY, "The menu froze");
	expect(wordsFor(KEY)).toBeUndefined();
	const newer = { ...words, text: "Something else" };
	holdWords(KEY, newer);
	dropSentDraft(KEY, "The menu froze");
	expect(wordsFor(KEY)).toBe(newer);
});
