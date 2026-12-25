import { describe, expect, it } from "vitest";
import { draftAfterFailure, leftInField } from "./draft";

describe("the field after a send", () => {
	const CLEARED = 10_000;
	const left = (sent: string, text: string, madeAt: number) =>
		leftInField({ clearedAt: CLEARED, sent }, { madeAt, text });

	it("keeps only what was typed since, when the change was made before the clear", () => {
		expect(left("Hello River", "Hello RiverI", CLEARED - 200)).toBe("I");
		expect(left("Hello River", "Hello River", CLEARED - 200)).toBe("");
	});

	it("does so for keys that arrive together", () => {
		expect(left("Hello", "Hello yo", CLEARED - 200)).toBe(" yo");
		expect(left("Hello", "Hello yo", CLEARED + 10)).toBe(" yo");
	});

	it("leaves a new word whole when it starts like the sent one", () => {
		expect(left("No", "Not", CLEARED + 300)).toBe("Not");
		expect(left("I", "In", CLEARED + 300)).toBe("In");
		expect(left("No", "Nothing", CLEARED + 300)).toBe("Nothing");
	});

	it("leaves the same message sent again alone, however soon", () => {
		expect(left("?", "?", CLEARED + 10)).toBe("?");
	});

	it("leaves text that doesn't hold the sent message alone", () => {
		expect(left("Hello River", "H", CLEARED - 200)).toBe("H");
	});

	it("gives back a message that failed, ahead of what was typed since", () => {
		expect(draftAfterFailure("Hello River", "")).toBe("Hello River");
		expect(draftAfterFailure("Hello River", "and")).toBe("Hello River\nand");
	});
});
