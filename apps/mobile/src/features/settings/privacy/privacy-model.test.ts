import { retentionShortens } from "@xolace/backend/shared";
import { describe, expect, it } from "vitest";
import { DELETE_COPY } from "@/features/settings/privacy/copy";
import {
	appLockSection,
	deleteSheet,
	deletionAlreadyRequested,
	kitRecord,
	memoryOn,
	retentionPick,
} from "@/features/settings/privacy/privacy-model";

describe("memoryOn", () => {
	it("is on unless turned off, as production reads it", () => {
		expect(memoryOn(undefined)).toBe(true);
		expect(memoryOn(true)).toBe(true);
		expect(memoryOn(false)).toBe(false);
	});
});

describe("retentionPick", () => {
	it("counts first when the period gets shorter", () => {
		expect(retentionShortens("indefinite", "1_year")).toBe(true);
		expect(retentionPick("indefinite", "6_months")).toBe("count");
		expect(retentionPick("1_year", "6_months")).toBe("count");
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
	it("adds the billing line on Xolace+ only, in the store's words", () => {
		expect(deleteSheet("account", "plus", "ios").stays.at(-1)).toBe(
			DELETE_COPY.plusBilling.ios
		);
		expect(deleteSheet("account", "plus", "android").stays.at(-1)).toBe(
			DELETE_COPY.plusBilling.android
		);
		expect(deleteSheet("account", "free", "ios").stays).toHaveLength(2);
		expect(deleteSheet("data", "plus", "ios")).toEqual(DELETE_COPY.sheets.data);
	});

	it("keeps the billing line while Xolace+ loads, so a Plus user is never told less", () => {
		expect(deleteSheet("account", "loading", "ios").stays.at(-1)).toBe(
			DELETE_COPY.plusBilling.ios
		);
		expect(deleteSheet("data", "loading", "ios")).toEqual(
			DELETE_COPY.sheets.data
		);
	});

	it("says credits are forfeited, purchased ones too, on every account sheet (#968)", () => {
		const line = "Your credits, including any you bought";
		for (const plus of ["free", "plus", "loading"] as const) {
			expect(deleteSheet("account", plus, "ios").goes).toContain(line);
		}
		expect(deleteSheet("data", "free", "ios").goes).not.toContain(line);
	});

	it("says on both sheets that the team keeps what it reviewed, also once a wipe has emptied their kits", () => {
		const stays = (kind: "account" | "data", states: string[]) =>
			deleteSheet(kind, "free", "ios", {
				chat: false,
				kits: {
					record: kitRecord(states.map((state) => ({ state }))),
					waiting: null,
				},
			}).stays;
		for (const kind of ["account", "data"] as const) {
			for (const states of [[], ["draft"], ["rejected", "listed"]]) {
				expect(stays(kind, states)).toContain(DELETE_COPY.kitRecord);
			}
		}
		// Kits switched off, or still loading.
		expect(kitRecord(null)).toBe(false);
		expect(kitRecord(undefined)).toBe(false);
	});

	it("says what stays of their chats while there is chat, and that the wipe leaves them", () => {
		const on = { chat: true, kits: { record: false, waiting: null } };
		const account = deleteSheet("account", "free", "ios", on);
		expect(account.stays).toContain(
			"Your chats, for the people you talked to, without your name or your messages. We hold what you sent for 30 days in case someone reports it, or longer if a report is open. Then it’s deleted."
		);
		expect(account.lead).toBe(DELETE_COPY.sheets.account.lead);
		const data = deleteSheet("data", "free", "ios", on);
		expect(data.stays).toContain(
			"Your chats, because each one belongs to two people. You can delete any message you sent, or delete your account."
		);
		expect(data.lead).toBe(
			"Everything you’ve written outside chat goes, now and for good. Your account stays, so you can start again."
		);
		// Someone banned from chat can't open one to delete a message there.
		const banned = { ...on, banned: true };
		expect(deleteSheet("data", "free", "ios", banned).stays).toContain(
			"Your chats, because each one belongs to two people."
		);
		expect(deleteSheet("account", "free", "ios", banned)).toEqual(account);
	});
});

describe("appLockSection (#1138)", () => {
	it("can't be turned on without a phone passcode, and says why", () => {
		expect(
			appLockSection({ available: false, on: false, timeout: "1_minute" })
		).toMatchObject({
			note: "Set a passcode on your phone to use the app lock. Xolace uses your phone’s own lock.",
			switchDisabled: true,
			timeouts: null,
		});
	});

	it("can always be turned off once on", () => {
		expect(
			appLockSection({ available: false, on: true, timeout: "1_minute" })
				.switchDisabled
		).toBe(false);
	});
});
