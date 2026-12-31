import { describe, expect, it, vi } from "vitest";
import { FREE, LETTER_WAITING, LETTER_WRITE } from "./dev/fixtures";
import {
	endLetterOffer,
	endSafeguard,
	type NextInput,
	nextKey,
	reminderOf,
} from "./session-end-model";

const LETTER = /letter/;

const DAY = { late: false, step: 2 };
const input = (
	slot: Omit<NextInput, "late" | "step">,
	extra: Partial<NextInput> = {}
): NextInput => ({ ...slot, ...DAY, ...extra });

describe("nextKey", () => {
	it("never pitches late, after a heavier answer, or against the cadence", () => {
		expect(nextKey(input(FREE.slot, { late: true }))).toBe("none");
		expect(nextKey(input(FREE.slot, { step: -3 }))).toBe("none");
		expect(nextKey(input(FREE.slot, { step: -2 }))).toBe("kfree");
		expect(nextKey(input({ ...FREE.slot, pitchAllowed: false }))).toBe("none");
		expect(nextKey(input({ ...FREE.slot, qualifies: false }))).toBe("none");
	});
});

describe("nextKey with letters", () => {
	it("never follows a heavier answer, no answer, or a late session", () => {
		for (const extra of [{ step: -1 }, { step: null }, { late: true }]) {
			expect(nextKey(input(LETTER_WAITING.slot, extra))).not.toMatch(LETTER);
			expect(nextKey(input(LETTER_WRITE.slot, extra))).not.toMatch(LETTER);
		}
		expect(nextKey(input(LETTER_WRITE.slot, { step: 0 }))).toBe("letterWrite");
		expect(nextKey(input(LETTER_WRITE.slot, { step: -1 }))).toBe("kfree");
	});
});

describe("the letters' slot and the safeguard", () => {
	const STEADY = { safeguardLevel: "gentle" as const };
	const offerWith = () =>
		vi.fn((_safeguard: boolean) => ({ waiting: true, write: true }));

	it("passes a Xolace+ safeguard to letters, so they can withhold both cards", () => {
		const offer = offerWith();
		endLetterOffer({ safeguardLevel: "crisis" }, null, offer);
		expect(offer).toHaveBeenCalledWith(true);
	});

	it("mirrors offerContext's rule: an escalation, elevated or crisis", () => {
		expect(endSafeguard({ escalationTriggered: true }, null)).toBe(true);
		expect(endSafeguard({ safeguardLevel: "elevated" }, null)).toBe(true);
		expect(endSafeguard({ safeguardLevel: "crisis" }, null)).toBe(true);
		expect(endSafeguard({ safeguardLevel: "gentle" }, null)).toBe(false);
		expect(endSafeguard({ safeguardLevel: "none" }, null)).toBe(false);
		expect(endSafeguard({}, null)).toBe(false);
	});

	it("keeps a free user's offer context as well as the session", () => {
		const active = { safeguardActive: true };
		expect(endSafeguard(STEADY, active)).toBe(true);
		expect(endSafeguard(STEADY, { safeguardActive: false })).toBe(false);
	});

	it("holds the slot until both are read, and treats a missing session as a safeguard", () => {
		const offer = offerWith();
		expect(endLetterOffer(undefined, null, offer)).toBeUndefined();
		expect(endLetterOffer(STEADY, undefined, offer)).toBeUndefined();
		expect(offer).not.toHaveBeenCalled();
		expect(endSafeguard(null, null)).toBe(true);
	});
});

describe("the reminder of a question they kept", () => {
	it.each<[string, string[], boolean | undefined, string | null]>([
		["offers one where a push can land", ["push"], true, "off"],
		[
			"never promises one this phone won't show",
			["push"],
			false,
			"out-of-reach",
		],
		["says nothing until the phone has answered", ["push"], undefined, null],
		[
			"counts on Telegram whatever the phone says",
			["push", "telegram"],
			false,
			"off",
		],
		["never promises one Xolace can't send", [], true, "out-of-reach"],
	])("%s", (_, remindBy, allowed, expected) => {
		const question = { remindable: true, remindBy, reminder: false };
		expect(reminderOf(question, allowed)).toBe(expected);
	});

	it("says nothing once asking for one would bring none", () => {
		for (const remindBy of [["push"], []]) {
			const question = { remindable: false, remindBy, reminder: false };
			expect(reminderOf(question, true)).toBeNull();
		}
	});

	it("can always be turned off again", () => {
		const question = { remindable: false, remindBy: [], reminder: true };
		expect(reminderOf(question, false)).toBe("on");
	});
});
