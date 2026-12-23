import { describe, expect, it, vi } from "vitest";
import {
	PLUS_OFFER_COOLDOWN_MS,
	PLUS_OFFER_FULL_STOP_MS,
} from "@/features/purchases/plus-offer-policy";
import {
	FREE,
	FREE_WEEK_OPEN,
	LETTER_WAITING,
	LETTER_WRITE,
	LISTENER,
	LOADING,
	STATE,
	UNLOCK,
	UPSELL,
} from "./dev/fixtures";
import {
	continueStep,
	dayOf,
	endLetterOffer,
	endSafeguard,
	momentGate,
	type NextInput,
	nextKey,
	type PitchContext,
	pitchAllowed,
	pitchDismissed,
	ratingsSignalsOf,
	savedMood,
	wordsToShare,
} from "./session-end-model";

const LETTER = /letter/;

const DAY = { late: false, step: 2 };
const input = (
	slot: Omit<NextInput, "late" | "step">,
	extra: Partial<NextInput> = {}
): NextInput => ({ ...slot, ...DAY, ...extra });

describe("wordsToShare", () => {
	it("offers nothing after the exit, or with no words", () => {
		expect(wordsToShare("exit", "Tired.")).toBeNull();
		expect(wordsToShare("solo", null)).toBeNull();
		expect(wordsToShare("solo", "  ")).toBeNull();
	});
});

describe("savedMood", () => {
	it("saves the word and where the thumb was", () => {
		expect(savedMood({ position: 0.2, step: -3, unsure: false })).toEqual({
			moodPosition: 0.2,
			postSessionMood: "heavier",
		});
		expect(savedMood({ position: 0.5, step: 0, unsure: false })).toEqual({
			moodPosition: 0.5,
			postSessionMood: "same",
		});
	});

	it("saves 'not sure' with no position, and nothing when skipped", () => {
		expect(savedMood({ position: 0.5, step: null, unsure: true })).toEqual({
			postSessionMood: "unsure",
		});
		expect(savedMood({ position: 0.5, step: null, unsure: false })).toBeNull();
	});
});

describe("dayOf", () => {
	it("rolls from yesterday's count when today just counted", () => {
		expect(dayOf(13, false)).toEqual({ from: 12, to: 13 });
	});

	it("holds still when today had counted, or nobody knows", () => {
		expect(dayOf(13, true)).toEqual({ from: 13, to: 13 });
		expect(dayOf(13, null)).toEqual({ from: 13, to: 13 });
		expect(dayOf(0, null)).toEqual({ from: 1, to: 1 });
	});
});

describe("nextKey", () => {
	it("holds the slot while a listener match or the plan is pending", () => {
		expect(nextKey(input(LOADING.slot))).toBe("loading");
		expect(nextKey(input({ ...STATE.slot, qualifies: undefined }))).toBe(
			"loading"
		);
	});

	it("stops holding after 2 s: an unknown answer counts as no", () => {
		const offline = { ...FREE.slot, qualifies: undefined, waitedOut: true };
		expect(nextKey(input(offline))).toBe("none");
		expect(
			nextKey(input({ ...STATE.slot, qualifies: undefined, waitedOut: true }))
		).toBe("none");
	});

	it("offers a matched listener first, to everyone", () => {
		expect(nextKey(input(LISTENER.slot))).toBe("listener");
		expect(nextKey(input({ ...LISTENER.slot, plus: false }))).toBe("listener");
	});

	it("gives Xolace+ its kindling, setting up until it lands", () => {
		expect(nextKey(input(STATE.slot))).toBe("kindling");
		expect(nextKey(input({ ...STATE.slot, kindlingReady: false }))).toBe(
			"kindlingSettingUp"
		);
	});

	it("shows a free user theirs being set up, even late or after a heavier answer (#1335)", () => {
		const free = { ...FREE.slot, settingUp: true };
		expect(nextKey(input(free, { late: true, step: -3 }))).toBe(
			"kindlingSettingUp"
		);
	});

	it("shows a kindling this session already made after Plus ends, never the pitch", () => {
		expect(nextKey(input({ ...STATE.slot, plus: false }))).toBe("kindling");
	});

	it("in an open week, pitches insights only after a session that earns no kindling (#1336)", () => {
		const open = { ...FREE_WEEK_OPEN.slot, upsell: true };
		expect(nextKey(input(open))).toBe("none");
		expect(nextKey(input({ ...open, qualifies: false }))).toBe("upsell");
	});

	it("never pitches late, after a heavier answer, or against the cadence", () => {
		expect(nextKey(input(FREE.slot, { late: true }))).toBe("none");
		expect(nextKey(input(FREE.slot, { step: -3 }))).toBe("none");
		expect(nextKey(input(FREE.slot, { step: -2 }))).toBe("kfree");
		expect(nextKey(input({ ...FREE.slot, pitchAllowed: false }))).toBe("none");
		expect(nextKey(input({ ...FREE.slot, qualifies: false }))).toBe("none");
	});
});

describe("nextKey with letters", () => {
	const READ = { waiting: true, write: true };
	const WRITE = { waiting: false, write: true };

	it("holds the slot until letters answer, then 2 s at most", () => {
		expect(nextKey(input({ ...FREE.slot, letters: undefined }))).toBe(
			"loading"
		);
		expect(
			nextKey(input({ ...FREE.slot, letters: undefined, waitedOut: true }))
		).toBe("kfree");
	});

	it("puts a matched listener above both letter cards", () => {
		expect(nextKey(input({ ...LISTENER.slot, letters: READ }))).toBe(
			"listener"
		);
	});

	it("puts a waiting letter above kindling, and kindling above writing one", () => {
		expect(nextKey(input({ ...STATE.slot, letters: READ }))).toBe("letterRead");
		expect(nextKey(input({ ...STATE.slot, letters: WRITE }))).toBe("kindling");
	});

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

describe("pitchAllowed", () => {
	const NOW = 1_000_000_000_000;
	const quiet: PitchContext = {
		dismissalCount: 0,
		fullStopSince: null,
		lastDismissedAt: undefined,
		now: NOW,
		previousSessionId: "s1",
		safeguardActive: false,
		sessionId: "s2",
		shownSessionId: null,
	};

	it("never sells during a safeguard", () => {
		expect(pitchAllowed({ ...quiet, safeguardActive: true })).toBe(false);
	});

	it("never shows two sessions running, but keeps this session's", () => {
		expect(pitchAllowed({ ...quiet, shownSessionId: "s1" })).toBe(false);
		expect(pitchAllowed({ ...quiet, shownSessionId: "s2" })).toBe(true);
	});

	it("shares its budget with the gift offer (#1035)", () => {
		expect(pitchAllowed({ ...quiet, giftShownSessionId: "s2" })).toBe(false);
		expect(pitchAllowed({ ...quiet, giftShownSessionId: "s1" })).toBe(false);
		expect(pitchAllowed({ ...quiet, giftShownSessionId: "s0" })).toBe(true);
	});

	it("rests a week after a dismissal, and a month after three", () => {
		const day = 24 * 60 * 60 * 1000;
		expect(pitchAllowed({ ...quiet, lastDismissedAt: NOW - day })).toBe(false);
		expect(
			pitchAllowed({ ...quiet, lastDismissedAt: NOW - PLUS_OFFER_COOLDOWN_MS })
		).toBe(true);
		const stopped = { ...quiet, dismissalCount: 3, fullStopSince: NOW - day };
		expect(pitchAllowed(stopped)).toBe(false);
		expect(
			pitchAllowed({ ...stopped, fullStopSince: NOW - PLUS_OFFER_FULL_STOP_MS })
		).toBe(true);
	});
});

describe("Continue", () => {
	const at = {
		asked: false,
		canAsk: true,
		late: false,
		moment: 1 as const,
		pending: false,
		step: -3,
	};

	it("ignores a second tap while the follow-up is open or moment 2 is coming", () => {
		expect(continueStep({ ...at, pending: true })).toBe("ignore");
		expect(continueStep({ ...at, moment: 2 })).toBe("ignore");
	});

	it("moves to moment 2 once, however many callers ask", () => {
		const gate = momentGate();
		expect(gate.busy).toBe(false);
		gate.hold();
		expect(gate.busy).toBe(true);
		expect(gate.enter()).toBe(true);
		expect(gate.enter()).toBe(false);
		expect(continueStep({ ...at, pending: gate.busy })).toBe("ignore");
	});
});

describe("pitchDismissed", () => {
	it("counts leaving past an untaken pitch as a no, and nothing else", () => {
		expect(pitchDismissed("kfree", false)).toBe(true);
		expect(pitchDismissed("kfree", true)).toBe(false);
		expect(pitchDismissed("kindling", false)).toBe(false);
		expect(pitchDismissed(null, false)).toBe(false);
	});
});

describe("nextKey with the unlock and upsell cards", () => {
	it("shows the unlock only on a steady session, every plan", () => {
		expect(nextKey(input({ ...UNLOCK.slot, plus: false }))).toBe("unlock");
		expect(nextKey(input(UNLOCK.slot, { late: true }))).toBe("kindling");
		expect(nextKey(input(UNLOCK.slot, { step: -1 }))).toBe("kindling");
		expect(nextKey(input(UNLOCK.slot, { step: null }))).toBe("kindling");
	});

	it("gives the free pitch's place to the upsell, under the pitch's rules", () => {
		expect(nextKey(input(UPSELL.slot))).toBe("upsell");
		expect(nextKey(input(UPSELL.slot, { step: -2 }))).toBe("upsell");
		expect(nextKey(input(UPSELL.slot, { late: true }))).toBe("none");
		expect(nextKey(input(UPSELL.slot, { step: -3 }))).toBe("none");
		expect(nextKey(input({ ...UPSELL.slot, pitchAllowed: false }))).toBe(
			"none"
		);
	});
});

describe("ratingsSignalsOf", () => {
	it("anything but heavier makes the first ask due", () => {
		for (const postSessionMood of ["lighter", "same", "unsure"] as const) {
			expect(ratingsSignalsOf({ moodPosition: 0.5, postSessionMood })).toEqual([
				"light-session",
			]);
		}
	});

	it("heavy enough for a follow-up holds the ask while it's open", () => {
		expect(
			ratingsSignalsOf({ moodPosition: 0.2, postSessionMood: "heavier" })
		).toEqual(["heavier-follow-up"]);
	});

	it("much heavier (step −4 and below) also starts the 48 h wait", () => {
		for (const moodPosition of [0.13, 0]) {
			expect(
				ratingsSignalsOf({ moodPosition, postSessionMood: "heavier" })
			).toEqual(["heavier-follow-up", "much-heavier"]);
		}
	});
});
