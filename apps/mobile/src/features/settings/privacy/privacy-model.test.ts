import { retentionShortens } from "@xolace/backend/shared";
import { describe, expect, it } from "vitest";
import { DELETE_COPY } from "@/features/settings/privacy/copy";
import {
	PAST_6_MONTHS,
	PAST_CAPPED,
	PRIVACY_6_MONTHS_ALERT,
} from "@/features/settings/privacy/dev/fixtures";
import {
	askAfterCount,
	deleteSheet,
	deletionAlreadyRequested,
	memoryOn,
	retentionPick,
	shownRetention,
} from "@/features/settings/privacy/privacy-model";

describe("memoryOn", () => {
	it("is on unless turned off, as production reads it", () => {
		expect(memoryOn(undefined)).toBe(true);
		expect(memoryOn(true)).toBe(true);
		expect(memoryOn(false)).toBe(false);
	});
});

describe("retentionPick", () => {
	it("does nothing for the saved choice", () => {
		expect(retentionPick("1_year", "1_year")).toBe("none");
	});

	it("counts first when the period gets shorter", () => {
		expect(retentionShortens("indefinite", "1_year")).toBe(true);
		expect(retentionPick("indefinite", "6_months")).toBe("count");
		expect(retentionPick("1_year", "6_months")).toBe("count");
	});

	it("just saves when the period gets longer: nothing would go", () => {
		expect(retentionPick("6_months", "1_year")).toBe("save");
		expect(retentionPick("1_year", "indefinite")).toBe("save");
	});
});

describe("askAfterCount", () => {
	it("asks only when something would go", () => {
		expect(askAfterCount({ capped: false, count: 0 })).toBe(false);
		expect(askAfterCount(PAST_6_MONTHS)).toBe(true);
		expect(askAfterCount(PAST_CAPPED)).toBe(true);
	});
});

describe("keepCard", () => {
	it("follows the choice being asked about while the alert is up", () => {
		const shown = shownRetention(
			PRIVACY_6_MONTHS_ALERT.retention,
			PRIVACY_6_MONTHS_ALERT.pending
		);
		expect(shown).toBe("6_months");
		expect(shownRetention("1_year", null)).toBe("1_year");
	});
});

describe("deletionAlreadyRequested", () => {
	it("an account_inactive refusal means an earlier attempt deleted it", () => {
		expect(deletionAlreadyRequested("account_inactive")).toBe(true);
		expect(deletionAlreadyRequested("unauthenticated")).toBe(false);
		expect(deletionAlreadyRequested(undefined)).toBe(false);
	});
});

describe("deleteSheet", () => {
	it("keeps production's Telegram line on the account sheet", () => {
		expect(deleteSheet("account", "free", "ios").stays).toContain(
			"If you linked Telegram, Xolace deletes the messages it still can, but Telegram keeps the rest of that chat’s history."
		);
	});

	it("adds the billing line on Xolace+ only, in the store's words", () => {
		expect(deleteSheet("account", "plus", "ios").stays.at(-1)).toBe(
			DELETE_COPY.plusBilling.ios
		);
		expect(deleteSheet("account", "plus", "android").stays.at(-1)).toBe(
			DELETE_COPY.plusBilling.android
		);
		expect(deleteSheet("account", "free", "ios").stays).toHaveLength(2);
		expect(deleteSheet("data", "plus", "ios")).toBe(DELETE_COPY.sheets.data);
	});

	it("keeps the billing line while Xolace+ loads, so a Plus user is never told less", () => {
		expect(deleteSheet("account", "loading", "ios").stays.at(-1)).toBe(
			DELETE_COPY.plusBilling.ios
		);
		expect(deleteSheet("data", "loading", "ios")).toBe(DELETE_COPY.sheets.data);
	});

	it("says credits are forfeited, purchased ones too, on every account sheet (#968)", () => {
		const line = "Your credits, including any you bought";
		for (const plus of ["free", "plus", "loading"] as const) {
			expect(deleteSheet("account", plus, "ios").goes).toContain(line);
		}
		expect(deleteSheet("data", "free", "ios").goes).not.toContain(line);
	});

	it("names the pieces a maker made on both sheets (#1008)", () => {
		const line = "Pieces you’ve made, and their music";
		expect(deleteSheet("data", "free", "ios").goes).toContain(line);
		expect(deleteSheet("account", "free", "ios").goes).toContain(line);
	});
});
