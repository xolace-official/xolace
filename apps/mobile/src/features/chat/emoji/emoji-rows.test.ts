import { describe, expect, it } from "vitest";
import { emojiRows } from "./emoji-rows";

const ONE_EMOJI = /^\p{RGI_Emoji}$/v;

const shown = (os: "android" | "ios", version: number | string) =>
	emojiRows(os, version).rows.flatMap((row) =>
		row.kind === "emoji" ? row.emoji : []
	);

describe("the emoji grid", () => {
	it("holds only what the server takes as one emoji, once each", () => {
		const all = shown("ios", "26.5");
		expect(all.filter((one) => !ONE_EMOJI.test(one))).toEqual([]);
		expect(new Set(all).size).toBe(all.length);
	});

	it.each([
		// Emoji 16, 15.1, 15, 14 and 13.1, then one every phone has.
		["ios", "18.4", ["🫩", "🙂‍↔️", "🩷", "🫠", "❤️‍🔥", "😀"]],
		["ios", "18.3.1", ["🙂‍↔️", "🩷", "🫠", "❤️‍🔥", "😀"]],
		["ios", "17.0", ["🩷", "🫠", "❤️‍🔥", "😀"]],
		["android", 36, ["🫩", "🙂‍↔️", "🩷", "🫠", "❤️‍🔥", "😀"]],
		["android", 33, ["🫠", "❤️‍🔥", "😀"]],
		["android", 30, ["😀"]],
	] as const)("leaves out what %s %s can't draw", (os, version, drawn) => {
		const all = new Set(shown(os, version));
		expect(
			["🫩", "🙂‍↔️", "🩷", "🫠", "❤️‍🔥", "😀"].filter((one) => all.has(one))
		).toEqual(drawn);
	});

	it("starts at the smileys, and says where each group starts", () => {
		const { groups, rows } = emojiRows("android", 24);
		expect(groups).toHaveLength(9);
		expect(groups[0]).toEqual({ at: 0, name: "smileys" });
		for (const { at, name } of groups) {
			expect(rows[at]).toMatchObject({ kind: "group", name });
		}
	});
});
