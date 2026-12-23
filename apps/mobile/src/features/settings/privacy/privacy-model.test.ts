import { retentionShortens } from "@xolace/backend/shared";
import { describe, expect, it } from "vitest";
import { DELETE_COPY, PRIVACY_COPY } from "@/features/settings/privacy/copy";
import {
	PAST_6_MONTHS,
	PAST_CAPPED,
	PRIVACY_6_MONTHS_ALERT,
} from "@/features/settings/privacy/dev/fixtures";
import {
	appLockSection,
	askAfterCount,
	deleteSheet,
	deletionAlreadyRequested,
	kitRecord,
	kitWaiting,
	memoryNote,
	memoryOn,
	retentionPick,
	shownRetention,
} from "@/features/settings/privacy/privacy-model";
import type { LockTimeout } from "@/lib/lock-timeouts";

const ENDS_EACH_TIME_BACK = /each time you come back to it\.$/;
const ENDS_AFTER_AN_HOUR = /after an hour away\.$/;
const ENDS_AFTER_A_MINUTE = /after a minute away\.$/;

describe("memoryOn", () => {
	it("is on unless turned off, as production reads it", () => {
		expect(memoryOn(undefined)).toBe(true);
		expect(memoryOn(true)).toBe(true);
		expect(memoryOn(false)).toBe(false);
	});
});

describe("memoryNote", () => {
	it("says support kits stay with memory off while kits are on", () => {
		expect(memoryNote(false)).toBe(PRIVACY_COPY.memoryNote);
		expect(memoryNote(true)).toBe(
			`${PRIVACY_COPY.memoryNote} ${PRIVACY_COPY.memoryKitsNote}`
		);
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

	it("says deleting their data closes a kit's review or another look, only while one waits", () => {
		const { goes } = DELETE_COPY.sheets.data;
		const goesWith = (states: string[]) =>
			deleteSheet("data", "free", "ios", {
				record: true,
				waiting: kitWaiting(states.map((state) => ({ state }))),
			}).goes;
		expect(goesWith(["listed", "appeal"])).toEqual([
			...goes,
			DELETE_COPY.kitWaiting.appeal,
		]);
		for (const state of ["in_review", "update_in_review"]) {
			expect(goesWith([state])).toEqual([
				...goes,
				DELETE_COPY.kitWaiting.review,
			]);
		}
		expect(goesWith(["listed", "rejected", "from_the_future"])).toEqual(goes);
		expect(kitWaiting(null)).toBeNull();
		expect(kitWaiting(undefined)).toBeNull();
	});

	it("says on both sheets that the team keeps what it reviewed, once a kit of theirs isn't a draft", () => {
		const stays = (kind: "account" | "data", states: string[]) =>
			deleteSheet(kind, "free", "ios", {
				record: kitRecord(states.map((state) => ({ state }))),
				waiting: null,
			}).stays;
		for (const kind of ["account", "data"] as const) {
			for (const state of ["rejected", "listed", "from_the_future"]) {
				expect(stays(kind, ["draft", state])).toContain(DELETE_COPY.kitRecord);
			}
			expect(stays(kind, ["draft"])).toEqual(DELETE_COPY.sheets[kind].stays);
		}
		// Kits switched off, or still loading.
		expect(kitRecord(null)).toBe(false);
		expect(kitRecord(undefined)).toBe(false);
	});

	it("names the pieces a maker made on both sheets (#1008)", () => {
		const line = "Pieces you’ve made, and their music";
		expect(deleteSheet("data", "free", "ios").goes).toContain(line);
		expect(deleteSheet("account", "free", "ios").goes).toContain(line);
	});
});

describe("appLockSection (#1138)", () => {
	it("hides the timeout picker while the lock is off", () => {
		expect(
			appLockSection({ available: true, on: false, timeout: "1_minute" })
				.timeouts
		).toBeNull();
	});

	it("offers exactly the five timeouts while on, the chosen one checked", () => {
		const { timeouts } = appLockSection({
			available: true,
			on: true,
			timeout: "1_minute",
		});
		expect(timeouts).toEqual([
			{ checked: false, id: "immediately", label: "Immediately" },
			{ checked: true, id: "1_minute", label: "1 minute" },
			{ checked: false, id: "5_minutes", label: "5 minutes" },
			{ checked: false, id: "15_minutes", label: "15 minutes" },
			{ checked: false, id: "1_hour", label: "1 hour" },
		]);
	});

	it("says when it locks again, by the timeout", () => {
		const note = (timeout: "immediately" | "1_hour") =>
			appLockSection({ available: true, on: true, timeout }).note;
		expect(note("immediately")).toMatch(ENDS_EACH_TIME_BACK);
		expect(note("1_hour")).toMatch(ENDS_AFTER_AN_HOUR);
	});

	it("reads a timeout it doesn't know as the minute, never as a blank", () => {
		const unknown = "2_hours" as LockTimeout;
		expect(
			appLockSection({ available: true, on: true, timeout: unknown }).note
		).toMatch(ENDS_AFTER_A_MINUTE);
	});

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
