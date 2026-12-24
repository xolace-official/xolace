import { describe, expect, it } from "vitest";
import { contactLeakIn, urlIn } from "./contactPatterns";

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
