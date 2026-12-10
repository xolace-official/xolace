import { afterEach, describe, expect, it } from "vitest";
import {
	draftFor,
	draftKey,
	dropDraft,
	dropSentDraft,
	forgetOtherAccounts,
	holdDraft,
} from "./feedback-draft";

const words = {
	kind: "bug",
	mayContact: true,
	text: "The menu froze",
} as const;

// A key no test uses: forgetting every other account empties the store.
afterEach(() => forgetOtherAccounts(draftKey("nobody", undefined, undefined)));

describe("feedback draft (#1067)", () => {
	it("gives the words back only to the sheet that lost them", () => {
		const composer = draftKey("user_a", "/pieces/compose", undefined);
		holdDraft(composer, words);
		expect(draftFor(draftKey("user_a", "/today", undefined))).toBeNull();
		expect(draftFor(draftKey("user_a", "/pieces/compose", "k57"))).toBeNull();
		expect(draftFor(composer)).toEqual(words);
	});

	it("never gives one account's words to another", () => {
		holdDraft(draftKey("user_a", "/settings", undefined), words);
		expect(draftFor(draftKey("user_b", "/settings", undefined))).toBeNull();
	});

	it("keeps each sheet's words when another sheet closes on its own", () => {
		const composer = draftKey("user_a", "/pieces/compose", undefined);
		const settings = draftKey("user_a", "/settings", undefined);
		holdDraft(composer, words);
		holdDraft(settings, { ...words, text: "Other words" });
		expect(draftFor(composer)).toEqual(words);
	});

	it("lets the words go once the sheet has them", () => {
		const key = draftKey("user_a", "/today", undefined);
		holdDraft(key, words);
		dropDraft(draftKey("user_a", "/elsewhere", undefined));
		expect(draftFor(key)).toEqual(words);
		dropDraft(key);
		expect(draftFor(key)).toBeNull();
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

	it("forgets the last account's words once another account opens a sheet", () => {
		const first = draftKey("user_a", "/today", undefined);
		const second = draftKey("user_b", "/settings", undefined);
		holdDraft(first, words);
		holdDraft(second, words);
		forgetOtherAccounts(second);
		expect(draftFor(first)).toBeNull();
		expect(draftFor(second)).toEqual(words);
	});
});
