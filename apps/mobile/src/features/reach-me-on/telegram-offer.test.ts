import { describe, expect, it } from "vitest";
import type { ChannelEntry } from "@/features/reach-me-on/reach-view";
import {
	type OfferContext,
	telegramOfferVisible,
} from "@/features/reach-me-on/telegram-offer";

const telegram = (over: Partial<ChannelEntry> = {}): ChannelEntry => ({
	available: true,
	channel: "telegram",
	everLinked: false,
	isFirst: false,
	linked: false,
	requiresPlus: false,
	status: "not_linked",
	...over,
});
const push: ChannelEntry = {
	available: true,
	channel: "push",
	isFirst: true,
	linked: true,
	requiresPlus: false,
	status: "linked",
};

const base: OfferContext = {
	answer: "lighter",
	channels: [push, telegram()],
	dismissed: false,
	escalationDerived: false,
	flagOn: true,
	tier: "standard",
};

describe("telegramOfferVisible", () => {
	it("never shows after heavier or any other answer", () => {
		for (const answer of ["heavier", "processed", "vent", null] as const) {
			expect(telegramOfferVisible({ ...base, answer })).toBe(false);
		}
	});

	it("never shows on an acute or crisis (escalation-derived) card", () => {
		expect(telegramOfferVisible({ ...base, tier: "acute" })).toBe(false);
		expect(telegramOfferVisible({ ...base, escalationDerived: true })).toBe(
			false
		);
	});

	it("never shows when the card's tier is missing", () => {
		expect(telegramOfferVisible({ ...base, tier: undefined })).toBe(false);
	});

	it("never shows once a past link has been purged", () => {
		const purged = telegram({ everLinked: true });
		expect(telegramOfferVisible({ ...base, channels: [push, purged] })).toBe(
			false
		);
	});
});
