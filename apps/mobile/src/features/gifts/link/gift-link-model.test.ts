import { describe, expect, it } from "vitest";
import {
	giftCodeFromLink,
	giftCodeFromReferrer,
	giftLinkRoute,
	pendingGiftOpen,
} from "./gift-link-model";

describe("giftCodeFromLink", () => {
	it("reads the code from the site's gift link", () => {
		expect(giftCodeFromLink("https://www.xolaceinc.com/gift/K7QX-29PM")).toBe(
			"K7QX-29PM"
		);
	});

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

describe("giftLinkRoute", () => {
	const link = "https://www.xolaceinc.com/gift/k7qx29pm";

	it("opens the claim sheet when someone signed in and onboarded can claim", () => {
		expect(giftLinkRoute(link, true)).toEqual({ path: "/gift/K7QX-29PM" });
	});

	it("keeps the code and opens the app's start while no one can claim yet", () => {
		expect(giftLinkRoute(link, false)).toEqual({
			keep: "K7QX-29PM",
			path: "/",
		});
	});

	it("leaves every other link alone", () => {
		expect(giftLinkRoute("xolace://lantern/abc", false)).toEqual({
			path: "xolace://lantern/abc",
		});
		expect(giftLinkRoute("/gift/nope", true)).toEqual({ path: "/gift/nope" });
	});
});

describe("pendingGiftOpen", () => {
	it("opens the claim sheet for a kept code", () => {
		expect(pendingGiftOpen({ code: "K7QX-29PM", promptDue: false })).toEqual({
			code: "K7QX-29PM",
			kind: "claim",
		});
	});

	it("a kept code wins over the after-onboarding prompt", () => {
		expect(pendingGiftOpen({ code: "K7QX-29PM", promptDue: true })).toEqual({
			code: "K7QX-29PM",
			kind: "claim",
		});
	});

	it("asks for a code once onboarding finished with none kept", () => {
		expect(pendingGiftOpen({ code: null, promptDue: true })).toEqual({
			kind: "prompt",
		});
	});

	it("opens nothing otherwise", () => {
		expect(pendingGiftOpen({ code: null, promptDue: false })).toBe(null);
	});
});
