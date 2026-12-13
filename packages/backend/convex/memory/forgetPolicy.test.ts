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

	it("matches across case and punctuation", () => {
		expect(
			withoutForgotten("KOFI, MOVED to accra!! ok", [
				{ text: "kofi moved to Accra" },
			])
		).toBe("ok");
	});

	it("leaves a text with nothing forgotten in it as it was", () => {
		expect(withoutForgotten(SAID, [{ text: "my sister Ama" }])).toBe(SAID);
		expect(withoutForgotten(SAID, [])).toBe(SAID);
	});

	it("keeps line breaks between the parts it keeps", () => {
		expect(
			withoutForgotten("Kofi moved to Accra.\n\nI slept badly.", [
				{ text: "Kofi moved to Accra" },
			])
		).toBe("I slept badly.");
	});
});

describe("entryText", () => {
	const ITEM = "Their brother Kofi lives in Accra.";

	it("keeps a quote that says enough to mean the item alone", () => {
		expect(entryText("My brother Kofi moved to Accra", ITEM)).toBe(
			"My brother Kofi moved to Accra"
		);
	});

	it("blocks by the item's sentence when the quote is a word or two", () => {
		expect(entryText("Kofi", ITEM)).toBe(ITEM);
		expect(entryText("my brother Kofi", ITEM)).toBe(ITEM);
		expect(entryText(undefined, ITEM)).toBe(ITEM);
	});

	it("leaves other sentences about them alone", () => {
		const entry = { itemText: ITEM, text: entryText("Kofi", ITEM) };
		const said = "Kofi called me today. My brother Kofi lives in Accra now.";
		expect(withoutForgotten(said, [entry])).toBe("Kofi called me today.");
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
		// An item that shares no word with its source: cut in the session the
		// quote was said in, where every sentence holding it goes; kept in
		// any other, which may say something else about them.
		const far = {
			itemText: "Kofi moved abroad.",
			quote: "Kofi",
			sessionId: "s1",
			text: "Kofi moved abroad.",
		};
		const source = "Kofi relocated overseas last spring. Work was long.";
		expect(withoutForgotten(source, [far], "s1")).toBe("Work was long.");
		expect(withoutForgotten(source, [far], "s2")).toBe(source);
		// A quote long enough to block by is the entry's text, kept once.
		expect(shortQuote("My brother Kofi moved to Accra", ITEM)).toBeUndefined();
	});
});
