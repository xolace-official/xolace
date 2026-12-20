import { describe, expect, it } from "vitest";
import { giftCodeFromLink, giftCodeFromReferrer } from "./gift-link-model";

describe("giftCodeFromLink", () => {
	it("reads it from the bare host, the app's scheme and a plain path", () => {
		expect(giftCodeFromLink("https://xolaceinc.com/gift/k7qx29pm")).toBe(
			"K7QX-29PM"
		);
		expect(giftCodeFromLink("xolace://gift/K7QX-29PM")).toBe("K7QX-29PM");
		expect(giftCodeFromLink("/gift/K7QX-29PM?from=share")).toBe("K7QX-29PM");
		expect(giftCodeFromLink("gift/K7QX-29PM/")).toBe("K7QX-29PM");
	});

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

describe("giftCodeFromReferrer", () => {
	it("reads gift_<code> from Play's install referrer", () => {
		expect(giftCodeFromReferrer("gift_K7QX29PM")).toBe("K7QX-29PM");
		expect(giftCodeFromReferrer("gift_k7qx-29pm")).toBe("K7QX-29PM");
	});

	it("finds it among campaign parameters, encoded or not", () => {
		expect(
			giftCodeFromReferrer("utm_source=site&utm_content=gift_K7QX-29PM")
		).toBe("K7QX-29PM");
		expect(giftCodeFromReferrer("utm_content%3Dgift_K7QX%2D29PM")).toBe(
			"K7QX-29PM"
		);
	});

	it("ignores an organic install or a referrer without a gift", () => {
		expect(
			giftCodeFromReferrer("utm_source=google-play&utm_medium=organic")
		).toBe(undefined);
		expect(giftCodeFromReferrer("gift_nope")).toBe(undefined);
		expect(giftCodeFromReferrer("")).toBe(undefined);
		expect(giftCodeFromReferrer(null)).toBe(undefined);
	});
});
