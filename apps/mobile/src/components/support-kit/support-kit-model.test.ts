import { describe, expect, it } from "vitest";
import {
	coverTokens,
	itemKicker,
	type KitPageItem,
	knownKind,
	makerLine,
	vouchedMark,
} from "@/components/support-kit/support-kit-model";

const item = (over: Partial<KitPageItem>): KitPageItem => ({
	howToTell: "You can start the next page",
	itemKey: "a",
	kind: "plain",
	name: "Ten minutes away",
	steps: [],
	whenToUse: "When revision stops going in",
	...over,
});

describe("a kit from a newer server (store-gap)", () => {
	it("draws an item of a kind this build doesn't know as a plain item", () => {
		expect(knownKind("letter")).toBe("plain");
		expect(itemKicker(item({ kind: "letter" }), 0, 4)).toBe(
			"1 of 4 · Your own step"
		);
	});

	it("draws an unknown cover as the default", () => {
		expect(coverTokens("aurora")).toEqual(coverTokens("dawn"));
	});

	it("shows no maker line or mark for a credit it doesn't know", () => {
		const maker = {
			credit: { kind: "collective" },
			type: "partner",
		} as unknown as Parameters<typeof makerLine>[0];
		expect(makerLine(maker)).toBeNull();
	});
});

describe("the vouched mark", () => {
	it("is for Xolacers and partners, never people or a former maker", () => {
		expect(
			vouchedMark({
				credit: { firstName: "Ama", kind: "person" },
				type: "xolacer",
			})
		).toBe("Vouched");
		expect(
			vouchedMark({
				credit: { firstName: "Efua", kind: "person" },
				type: "user",
			})
		).toBeNull();
		expect(vouchedMark({ credit: { kind: "former" }, type: "xolacer" })).toBe(
			null
		);
	});
});
