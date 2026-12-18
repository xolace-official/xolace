import { describe, expect, it } from "vitest";
import { opensOnlyTheApp, routerPath } from "./router-path";

const SCHEME_SEPARATOR = /:\/\//;

describe("routerPath", () => {
	it.each([
		["xolace://gift-code", "/gift-code"],
		["xolace://gift/K7QX-29PM", "/gift/K7QX-29PM"],
		["xolace:///talk-style", "/talk-style"],
		["xolace://vent?from=widget", "/vent?from=widget"],
		["exp+xolace://quotes#today", "/quotes#today"],
		["https://www.xolaceinc.com/settings/gifts?x=1", "/settings/gifts?x=1"],
		["/library/rain?from=share", "/library/rain?from=share"],
		["library/rain", "/library/rain"],
		["xolace://", "/"],
		[
			"exp+xolace://expo-development-client/?url=http%3A%2F%2Flocalhost%3A9041",
			"/",
		],
		["exp+xolace://expo-development-client/", "/"],
		[
			"xolace://gift-code?__expo_disable_fab=1&from=widget",
			"/gift-code?from=widget",
		],
		["xolace://quotes?__expo_url=xolace%3A%2F%2Fvent", "/vent"],
	])("%s opens %s", (link, path) => {
		expect(routerPath(link)).toBe(path);
	});

	it("never leaves a scheme the router would hand to the OS", () => {
		expect(routerPath("xolace://talk-style")).not.toMatch(SCHEME_SEPARATOR);
	});
});

describe("opensOnlyTheApp", () => {
	it("is the landing with or without a query", () => {
		expect(opensOnlyTheApp("/")).toBe(true);
		expect(opensOnlyTheApp("/?from=widget")).toBe(true);
		expect(opensOnlyTheApp("/talk-style")).toBe(false);
	});
});
