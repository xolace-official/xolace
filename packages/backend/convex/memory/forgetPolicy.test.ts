import { describe, expect, it } from "vitest";
import { entryText, shortQuote, withoutForgotten } from "./forgetPolicy";

const SAID =
	"Work was loud again. My brother Kofi moved to Accra last spring. I miss him. The bus was late.";

describe("withoutForgotten", () => {
	it("drops the sentences their forgotten words are in, and keeps the rest", () => {
		expect(
			withoutForgotten(SAID, [{ text: "My brother Kofi moved to Accra" }])
		).toBe("Work was loud again. I miss him. The bus was late.");
	});

	it("drops a sentence that says what the forgotten item says, in other words", () => {
		expect(
			withoutForgotten("Kofi lives in Accra now, he moved. The bus was late.", [
				{ itemText: "Kofi lives in Accra.", text: "my brother" },
			])
		).toBe("The bus was late.");
	});

	it("drops every sentence a quote spans", () => {
		expect(
			withoutForgotten("It was hard. Kofi left. For Accra. Anyway.", [
				{ text: "Kofi left. For Accra" },
			])
		).toBe("It was hard. Anyway.");
	});
});

describe("entryText", () => {
	const ITEM = "Their brother Kofi lives in Accra.";

	it("blocks by the item's sentence when the quote is a word or two", () => {
		expect(entryText("Kofi", ITEM)).toBe(ITEM);
		expect(entryText("my brother Kofi", ITEM)).toBe(ITEM);
		expect(entryText(undefined, ITEM)).toBe(ITEM);
	});

	it("still cuts the sentence a short quote's item was read from, however the item words it", () => {
		const entry = {
			itemText: ITEM,
			quote: shortQuote("Kofi", ITEM),
			text: entryText("Kofi", ITEM),
		};
		expect(entry.quote).toBe("Kofi");
		const said =
			"Kofi called me today. My brother Kofi moved to Accra last spring.";
		expect(withoutForgotten(said, [entry])).toBe("Kofi called me today.");
		const far = {
			itemText: "Kofi moved abroad.",
			quote: "Kofi",
			sessionId: "s1",
			text: "Kofi moved abroad.",
		};
		const source = "Kofi relocated overseas last spring. Work was long.";
		expect(withoutForgotten(source, [far], "s1")).toBe("Work was long.");
		expect(withoutForgotten(source, [far], "s2")).toBe(source);
		expect(shortQuote("My brother Kofi moved to Accra", ITEM)).toBeUndefined();
	});
});
