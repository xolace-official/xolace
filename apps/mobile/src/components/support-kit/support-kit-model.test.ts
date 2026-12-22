import { describe, expect, it } from "vitest";
import {
	coverTokens,
	itemKindLabel,
	type KitPageItem,
	knownKind,
	makerLine,
	remixLine,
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
		expect(itemKindLabel(item({ kind: "letter" }))).toBe("Something to do");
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

describe("a remix's credit", () => {
	const from = (credit?: unknown) =>
		remixLine({
			remixOf: {
				original: { maker: { credit, type: "user" }, name: "Exam night" },
			},
		} as Parameters<typeof remixLine>[0]);

	it("names the original and its maker, or neither when the server sends neither", () => {
		expect(from({ firstName: "Ama", kind: "person" })).toBe(
			"Remixed from Exam night by Ama"
		);
		expect(from({ campus: "KNUST", firstName: "Efua", kind: "person" })).toBe(
			"Remixed from Exam night by Efua · KNUST"
		);
		expect(from({ kind: "team" })).toBe(
			"Remixed from Exam night by the Xolace team"
		);
		expect(from({ kind: "collective" })).toBe("Remixed from Exam night");
		expect(remixLine({ remixOf: {} })).toBe("Remixed from a kit on Xolace");
		expect(remixLine({})).toBeNull();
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
