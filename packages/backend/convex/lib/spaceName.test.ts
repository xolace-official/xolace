import { describe, expect, it } from "vitest";
import { validateSpaceName } from "./spaceName";

describe("validateSpaceName deny list", () => {
	it.each([
		"ChatGPT",
		"claude",
		"Gemini",
		"OpenAI",
		"Siri",
		"GPT4",
		"Claude-Juniper",
		"Therapist",
		"Dr-Maya",
		"DrJones",
		"Nurse",
		"counsellor",
	])("rejects %s", (name) => {
		expect(validateSpaceName(name).ok).toBe(false);
	});

	it.each([
		"Ember",
		"Juniper",
		"Mum",
		"Drew",
		"Therese",
		"Claudette",
		"Nana-Rose",
	])("allows %s", (name) => {
		expect(validateSpaceName(name)).toEqual({ ok: true, trimmed: name });
	});

	it("rejects an AI product name", () => {
		expect(validateSpaceName("ChatGPT").ok).toBe(false);
	});

	it("allows a person's name that contains an AI product's letters", () => {
		expect(validateSpaceName("Claudette")).toEqual({
			ok: true,
			trimmed: "Claudette",
		});
	});
});
