import { describe, expect, it } from "vitest";
import { giftCodeFromLink } from "./gift-link-model";

describe("giftCodeFromLink", () => {
	it("ignores links that aren't a gift, or whose code can't be one", () => {
		expect(giftCodeFromLink("https://www.xolaceinc.com/lantern/k7qx")).toBe(
			undefined
		);
		expect(giftCodeFromLink("https://www.xolaceinc.com/gift/nope")).toBe(
			undefined
		);
		expect(giftCodeFromLink("https://evil.example/gift/K7QX-29PM")).toBe(
			undefined
		);
		expect(giftCodeFromLink("/settings/gifts")).toBe(undefined);
	});
});
