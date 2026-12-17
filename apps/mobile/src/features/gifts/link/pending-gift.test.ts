import { beforeEach, describe, expect, it } from "vitest";
import {
	awaitsReferrer,
	keepGiftCode,
	keepReferrerGift,
	noteGiftOpened,
	notePromptDue,
	resetPendingGiftForTest,
	routeKeepingGiftCode,
	setCanClaim,
	takePendingGift,
} from "./pending-gift";

const LINK = "https://www.xolaceinc.com/gift/K7QX-29PM";

describe("pending gift", () => {
	beforeEach(() => resetPendingGiftForTest());

	it("keeps a gift link's code while no one can claim, and hands it over once", () => {
		expect(routeKeepingGiftCode(LINK)).toBe("/");
		expect(takePendingGift()).toEqual({ code: "K7QX-29PM", kind: "claim" });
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
		expect(takePendingGift()).toEqual({ code: "K7QX-29PM", kind: "claim" });
	});

	it("the newest code wins: a later link or a typed code replaces an earlier one", () => {
		routeKeepingGiftCode(LINK);
		keepGiftCode("ABCD-2345");
		expect(takePendingGift()).toEqual({ code: "ABCD-2345", kind: "claim" });
	});

	it("an install referrer's code never replaces one already kept", () => {
		routeKeepingGiftCode(LINK);
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toEqual({ code: "K7QX-29PM", kind: "claim" });
		expect(takePendingGift()).toBe(null);
	});

	it("keeps an install referrer's code when nothing came first", () => {
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toEqual({ code: "ABCD-2345", kind: "claim" });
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
		expect(awaitsReferrer("android")).toBe(true);
		routeKeepingGiftCode("/gift/K7QX-29PM");
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
	});

	it("a referrer read that lands after a typed code opened its claim sheet opens nothing", () => {
		notePromptDue();
		noteGiftOpened();
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
		expect(awaitsReferrer("android")).toBe(false);
	});

	it("a referrer read that lands after a link opened its claim sheet opens nothing", () => {
		setCanClaim(true);
		routeKeepingGiftCode(LINK);
		keepReferrerGift("gift_ABCD2345");
		expect(takePendingGift()).toBe(null);
		expect(awaitsReferrer("android")).toBe(false);
	});

	it("on Android, waits for the install referrer until it's read; never on iOS", () => {
		expect(awaitsReferrer("android")).toBe(true);
		expect(awaitsReferrer("ios")).toBe(false);
		keepReferrerGift(null);
		expect(awaitsReferrer("android")).toBe(false);
	});

	it("asks for a code once after onboarding, unless a code is kept", () => {
		notePromptDue();
		expect(takePendingGift()).toEqual({ kind: "prompt" });
		expect(takePendingGift()).toBe(null);

		notePromptDue();
		routeKeepingGiftCode(LINK);
		expect(takePendingGift()).toEqual({ code: "K7QX-29PM", kind: "claim" });
		expect(takePendingGift()).toBe(null);
	});
});
