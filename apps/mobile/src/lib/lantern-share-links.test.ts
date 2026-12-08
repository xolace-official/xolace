import { describe, expect, it } from "vitest";
import { lanternSystemPath } from "@/lib/lantern-share-links";

describe("lanternSystemPath", () => {
	it.each([
		[
			"https://www.xolaceinc.com/lantern/calm?from=share",
			"/library/calm?from=share",
		],
		["/lantern/calm", "/library/calm?from=share"],
	])("%s → %s", (input, expected) => {
		expect(lanternSystemPath(input)).toBe(expected);
	});

	it.each([
		"https://www.xolaceinc.com/",
		"https://www.xolaceinc.com/lantern",
		"https://www.xolaceinc.com/lantern/calm/extra",
		"https://evil.example/lantern/calm",
		"https://xolaceinc.com.evil.example/lantern/calm",
		"xolace://library/calm?from=share",
		"xolace://crisis-resources?from=telegram",
		"/explore/library/hub/calm",
	])("leaves %s alone", (input) => {
		expect(lanternSystemPath(input)).toBe(input);
	});
});
