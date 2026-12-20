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
import { keepGiftCode, noteGiftOpened, notePromptDue } from "./pending-gift";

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
const PROMPT = { type: "prompt" };

const LINK = "https://www.xolaceinc.com/gift/K7QX-29PM";

describe("pending gift", () => {
	beforeEach(() => resetPendingLinksForTest());

	it("keeps a gift link's code while no one can claim, and hands it over once", () => {
		expect(routeKeepingGiftCode(LINK)).toBe("/");
		expect(takePendingGift()).toEqual(claim("K7QX-29PM"));
		expect(takePendingGift()).toBe(null);
	});

	it("routes straight to the claim sheet when someone can claim, keeping nothing", () => {
		setCanClaim(true);
		expect(routeKeepingGiftCode(LINK)).toBe("/gift/K7QX-29PM");
		expect(takePendingGift()).toBe(null);
	});

	it("keeps the code while the app lock holds navigation, even when someone can claim", () => {
		setCanClaim(true);
		expect(routeKeepingGiftCode(LINK, true)).toBe("/");
		expect(takePendingGift()).toEqual(claim("K7QX-29PM"));
	});

	it("the newest code wins: a later link or a typed code replaces an earlier one", () => {
		routeKeepingGiftCode(LINK);
		keepGiftCode("ABCD-2345");
		expect(takePendingGift()).toEqual(claim("ABCD-2345"));
	});

	it("an install referrer's code never replaces one already kept", () => {
		routeKeepingGiftCode(LINK);
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toEqual(claim("K7QX-29PM"));
		expect(takePendingGift()).toBe(null);
	});

	it("keeps an install referrer's code when nothing came first", () => {
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toEqual(claim("ABCD-2345"));
	});

	it("a link that opens its claim sheet now drops an older kept code and the prompt", () => {
		keepGiftCode("ABCD-2345");
		notePromptDue();
		setCanClaim(true);
		expect(routeKeepingGiftCode(LINK)).toBe("/gift/K7QX-29PM");
		expect(takePendingGift()).toBe(null);
	});

	it("a gift's own path opening its claim sheet drops an older kept code too", () => {
		keepGiftCode("ABCD-2345");
		notePromptDue();
		setCanClaim(true);
		expect(routeKeepingGiftCode("/gift/K7QX-29PM")).toBe("/gift/K7QX-29PM");
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
	});

	it("a referrer read that lands after a gift's own path opened its claim sheet opens nothing", () => {
		setCanClaim(true);
		expect(awaitsReferrer(GIFT_LINK, "android")).toBe(true);
		routeKeepingGiftCode("/gift/K7QX-29PM");
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
	});

	it("a referrer read that lands after a typed code opened its claim sheet opens nothing", () => {
		notePromptDue();
		noteGiftOpened();
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
		expect(awaitsReferrer(GIFT_LINK, "android")).toBe(false);
	});

	it("a referrer read that lands after a link opened its claim sheet opens nothing", () => {
		setCanClaim(true);
		routeKeepingGiftCode(LINK);
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
		expect(awaitsReferrer(GIFT_LINK, "android")).toBe(false);
	});

	it("on Android, waits for the install referrer until it's read; never on iOS", () => {
		expect(awaitsReferrer(GIFT_LINK, "android")).toBe(true);
		expect(awaitsReferrer(GIFT_LINK, "ios")).toBe(false);
		keepReferrerGift(null);
		expect(awaitsReferrer(GIFT_LINK, "android")).toBe(false);
	});

	it("asks for a code once after onboarding, unless a code is kept", () => {
		notePromptDue();
		expect(takePendingGift()).toEqual(PROMPT);
		expect(takePendingGift()).toBe(null);

		notePromptDue();
		routeKeepingGiftCode(LINK);
		expect(takePendingGift()).toEqual(claim("K7QX-29PM"));
		expect(takePendingGift()).toBe(null);
	});
});
