import { beforeEach, describe, expect, it } from "vitest";
import { setLinkOpener } from "@/lib/pending-links/link-openers";
import {
	awaitsReferrer,
	keepReferrerLink,
	resetPendingLinksForTest,
	routeKeepingLinks,
	takePendingLink,
} from "@/lib/pending-links/pending-links";
import { GIFT_LINK } from "./gift-link-model";

/** The shared pending links with gifts the one kind, as `+native-intent` and the host use them. */
const routeKeepingGiftCode = (path: string, held = false) =>
	routeKeepingLinks([GIFT_LINK], path, held);
const keepReferrerGift = (referrer: string | null) =>
	keepReferrerLink([GIFT_LINK], referrer);
const setCanClaim = (value: boolean) =>
	setLinkOpener(GIFT_LINK, value ? () => "/gift-code" : null);
const takePendingGift = () => takePendingLink(GIFT_LINK);
/** The claim sheet for a code; where it came from doesn't matter to gifts. */
const claim = (code: string) =>
	expect.objectContaining({ type: "link", value: code });

const LINK = "https://www.xolaceinc.com/gift/K7QX-29PM";

describe("pending gift", () => {
	beforeEach(() => resetPendingLinksForTest());

	it("keeps a gift link's code while no one can claim, and hands it over once", () => {
		expect(routeKeepingGiftCode(LINK)).toBe("/");
		expect(takePendingGift()).toEqual(claim("K7QX-29PM"));
		expect(takePendingGift()).toBe(null);
	});

	it("keeps the code while the app lock holds navigation, even when someone can claim", () => {
		setCanClaim(true);
		expect(routeKeepingGiftCode(LINK, true)).toBe("/");
		expect(takePendingGift()).toEqual(claim("K7QX-29PM"));
	});

	it("a referrer read that lands after a gift's own path opened its claim sheet opens nothing", () => {
		setCanClaim(true);
		expect(awaitsReferrer(GIFT_LINK, "android")).toBe(true);
		routeKeepingGiftCode("/gift/K7QX-29PM");
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
	});
});
