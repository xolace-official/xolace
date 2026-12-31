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

	it("has Block before those, apart from both and in red, for either person", () => {
		const flat = flatActs({ ...CHAT, canBlock: true, stops: ["rest", "end"] });
		expect(
			menuOf(flat, true).map(({ danger, divider, label }) => [
				label,
				divider,
				danger,
			])
		).toEqual([
			["Unmute", false, false],
			["Archive", false, false],
			["Block", true, true],
			["Rest this chat", true, false],
			["End this chat", false, true],
		]);
		const seekers = menuOf(flatActs({ ...CHAT, canBlock: true }), false);
		expect(seekers.at(-1)).toMatchObject({ disabled: true, label: "Block" });
	});

	it("has their Xolacer's page first, for a seeker", () => {
		const flat = flatActs({ ...CHAT, profile: true });
		expect(flat).toEqual(["profile", "unmute", "archive"]);
		expect(menuOf(flat, false)[0]).toMatchObject({
			disabled: true,
			label: "View profile",
		});
	});

	it("has the rating after what is only theirs, and before Block", () => {
		const flat = flatActs({ ...CHAT, canBlock: true, rates: "rate" });
		expect(flat).toEqual(["unmute", "archive", "rate", "block"]);
		expect(menuOf(["rate", "change_rating"], true)).toMatchObject([
			{ danger: false, label: "Rate this chat" },
			{ danger: false, label: "Change your rating" },
		]);
	});

	it("has Report, with their name, apart with Block, or alone after a block", () => {
		const labels = (canBlock: boolean) =>
			menuOf(
				flatActs({ ...CHAT, canBlock, reports: "River", stops: ["end"] }),
				true,
				"River"
			)
				.slice(2)
				.map(({ danger, divider, label }) => [label, divider, danger]);
		expect(labels(true)).toEqual([
			["Report River", true, false],
			["Block", false, true],
			["End this chat", true, true],
		]);
		expect(labels(false)).toEqual([
			["Report River", true, false],
			["End this chat", true, true],
		]);
	});

	it("greys them without a connection, and has neither for a seeker", () => {
		const items = menuOf(flatActs({ ...CHAT, stops: ["end"] }), false);
		expect(items.at(-1)).toMatchObject({ disabled: true, divider: true });
		expect(flatActs(CHAT)).toEqual(["unmute", "archive"]);
	});
});
