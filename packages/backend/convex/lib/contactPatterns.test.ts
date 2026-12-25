import { describe, expect, it } from "vitest";
import { contactLeakIn, contactsIn, urlIn } from "./contactPatterns";
import { UK_HELPLINE } from "./crisisResources.helpers";

describe("contactLeakIn", () => {
	it.each([
		["a phone number", "call me on 0244 123 4567 any time"],
		["an international number", "my number is +233 (24) 412-3456"],
		["a handle", "find me @quiet.river if you want"],
		["an app name", "we could talk on WhatsApp instead"],
		["a short app name after my/on/via", "dm me on snap"],
		["an email", "write to me at someone.kind@example.co.uk"],
	])("finds %s", (_label, text) => {
		expect(contactLeakIn(text)).toBe(true);
	});

	it.each([
		["a listed helpline", `call ${UK_HELPLINE}`],
		["Instagram, only mentioned", "I saw it on Instagram"],
	])("still finds %s in a letter: only chat judges those", (_label, text) => {
		expect(contactLeakIn(text)).toBe(true);
	});

	it.each([
		["ordinary words", "I slept and felt better"],
		["short numbers", "from 10 to 12, in 2015"],
		["single digits", "1 2 3 4 5 6 7 8 9 10"],
	])("finds nothing in %s", (_label, text) => {
		expect(contactLeakIn(text)).toBe(false);
	});
});

describe("contactsIn", () => {
	it("gives each one as it was written, and where", () => {
		expect(
			contactsIn("0244 123 4567 or @quiet.river, not 12 34, or Insta")
		).toEqual([
			{ at: 0, written: "0244 123 4567" },
			{ at: 16, written: " @quiet.river" },
			{ at: 45, written: "Insta" },
		]);
	});
});

describe("urlIn", () => {
	it.each([
		["a scheme", "this helped me: https://example.org/help"],
		["www", "look up www.something.net"],
		["a bare domain", "go to calmplace.app tonight"],
	])("finds %s", (_label, text) => {
		expect(urlIn(text)).toBe(true);
	});
});
