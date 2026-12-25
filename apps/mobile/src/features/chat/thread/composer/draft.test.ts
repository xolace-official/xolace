import { describe, expect, it } from "vitest";
import { draftAfterFailure, leftInField } from "./draft";

describe("the field after a send", () => {
	const sending = (sent: string, since: number, seen = sent) => ({
		seen,
		sent,
		since,
	});

	it("keeps only what was typed since, when the sent text comes back", () => {
		const sent = "Hello River";
		expect(leftInField(sending(sent, 20), "Hello RiverI")).toBe("I");
		expect(leftInField(sending(sent, 20), sent)).toBe("");
	});

	it("still does when the clear is a second late and more keys have landed", () => {
		const late = sending("Hello River", 1200, "Hello River an");
		expect(leftInField(late, "Hello River and")).toBe(" and");
	});

	it("leaves a new message alone", () => {
		expect(leftInField(sending("Hello River", 20), "H")).toBe("H");
		expect(leftInField(sending("?", 400), "?")).toBe("?");
		expect(leftInField(sending("Hello", 5000), "Hello!")).toBe("Hello!");
	});

	it("leaves a word that was swiped, dictated or pasted whole", () => {
		expect(leftInField(sending("No", 300), "Nothing")).toBe("Nothing");
	});

	it("gives back a message that failed, ahead of what was typed since", () => {
		expect(draftAfterFailure("Hello River", "")).toBe("Hello River");
		expect(draftAfterFailure("Hello River", "and")).toBe("Hello River\nand");
	});
});
