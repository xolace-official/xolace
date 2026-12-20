import { describe, expect, it } from "vitest";
import { linkRoute } from "@/lib/pending-links/pending-link-model";
import {
	GIFT_LINK,
	giftCodeFromLink,
	giftCodeFromReferrer,
} from "./gift-link-model";

/** Where `+native-intent` sends a link with gifts the one kind. */
const giftLinkRoute = (path: string, canClaim: boolean) =>
	linkRoute([GIFT_LINK], path, () => canClaim);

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

describe("a gift link's route", () => {
	const link = "https://www.xolaceinc.com/gift/k7qx29pm";

	it("opens the claim sheet when someone signed in and onboarded can claim", () => {
		expect(giftLinkRoute(link, true)).toEqual({
			opened: "gift",
			path: "/gift/K7QX-29PM",
		});
	});

	it("keeps the code and opens the app's start while no one can claim yet", () => {
		expect(giftLinkRoute(link, false)).toEqual({
			keep: "K7QX-29PM",
			kind: "gift",
			path: "/",
		});
	});

	it("leaves every other link alone", () => {
		expect(giftLinkRoute("xolace://lantern/abc", false)).toEqual({
			path: "xolace://lantern/abc",
		});
		expect(giftLinkRoute("/gift/nope", true)).toEqual({
			path: "/gift/nope",
		});
	});
});
