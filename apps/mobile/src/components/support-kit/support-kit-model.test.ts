import { describe, expect, it } from "vitest";
import {
	coverTokens,
	itemKindLabel,
	type KitPageItem,
	knownKind,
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
});
