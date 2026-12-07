import { describe, expect, it, vi } from "vitest";
import {
	allowlisted,
	trackGiftLinkShared,
	trackGiftOffer,
	trackGiftPurchase,
} from "./gift-analytics";

const recorder = () => ({ capture: vi.fn() });

describe("gift events (#1024)", () => {
	it("sends a purchase step with its product only", () => {
		const posthog = recorder();
		trackGiftPurchase(posthog, "bought", "xolace_gift_credits_240");
		expect(posthog.capture).toHaveBeenCalledWith("gift_purchase_bought", {
			product: "xolace_gift_credits_240",
		});
	});

	it("sends a shared link with the gift's kind, never its code or link", () => {
		const posthog = recorder();
		trackGiftLinkShared(posthog, "credits");
		expect(posthog.capture).toHaveBeenCalledWith("gift_link_shared", {
			kind: "credits",
		});
		const sneaked = {
			code: "K7QX-29PM",
			kind: "credits",
		} as unknown as Parameters<typeof allowlisted<"gift_link_shared">>[1];
		expect(allowlisted("gift_link_shared", sneaked)).toEqual({
			kind: "credits",
		});
	});

	it("never fails the tap when a capture throws", () => {
		const posthog = {
			capture: vi.fn(() => {
				throw new Error("offline");
			}),
		};
		const quiet = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		expect(() => trackGiftLinkShared(posthog, "credits")).not.toThrow();
		quiet.mockRestore();
	});

	it("sends a gift offer's tap with its moment only (#1035)", () => {
		const posthog = recorder();
		trackGiftOffer(posthog, "opened", "gifting_season");
		trackGiftOffer(posthog, "dismissed", "letter_sent");
		expect(posthog.capture.mock.calls).toEqual([
			["gift_offer_opened", { moment: "gifting_season" }],
			["gift_offer_dismissed", { moment: "letter_sent" }],
		]);
	});
});
