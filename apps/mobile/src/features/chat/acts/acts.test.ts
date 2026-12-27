import { describe, expect, it } from "vitest";
import { flatActs, menuOf } from "./acts";

const CHAT = { archived: false, muted: true };

describe("the menu in a Xolacer's chat", () => {
	it("has Rest and End last and apart, with End in red", () => {
		const items = menuOf(flatActs({ ...CHAT, stops: ["rest", "end"] }), true);
		expect(
			items.map(({ danger, divider, label }) => [label, divider, danger])
		).toEqual([
			["Unmute", false, false],
			["Archive", false, false],
			["Rest this chat", true, false],
			["End this chat", false, true],
		]);
	});

	it("greys them without a connection, and has neither for a seeker", () => {
		const items = menuOf(flatActs({ ...CHAT, stops: ["end"] }), false);
		expect(items.at(-1)).toMatchObject({ disabled: true, divider: true });
		expect(flatActs(CHAT)).toEqual(["unmute", "archive"]);
	});
});
