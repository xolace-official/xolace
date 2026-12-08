import { describe, expect, it } from "vitest";
import { bareLinks } from "./bare-links";

describe("bareLinks", () => {
	it("finds web addresses with or without a scheme, and emails, in order", () => {
		expect(
			bareLinks(
				"Read xolace.app/lantern, write to hello@xolace.app, or see https://a.co/x."
			)
		).toEqual([
			{ url: "http://xolace.app/lantern", words: "xolace.app/lantern" },
			{ url: "mailto:hello@xolace.app", words: "hello@xolace.app" },
			{ url: "https://a.co/x", words: "https://a.co/x" },
		]);
	});

	it("leaves versions and words with dots alone", () => {
		expect(bareLinks("Node.js, v1.2.3, e.g. this. End.")).toEqual([]);
	});
});
