import { describe, expect, it, vi } from "vitest";
import { LETTER_MOTION } from "./letter-motion";
import {
	afterAnswer,
	answerOf,
	canSend,
	draftAfter,
	heldAgain,
	lateMoves,
	type SentLetter,
	sentShown,
} from "./letters-model";

vi.mock(
	"react-native-reanimated",
	() => import("@/design/testing/reanimated-stub")
);

const FORTY = "x".repeat(40);

describe("answerOf: the check's six outcomes", () => {
	it("rests for care at risk, with no line", () => {
		expect(answerOf({ kind: "risk" })).toEqual({ next: "care" });
	});
});

describe("heldAgain and canSend: a held letter, compared trimmed (W4)", () => {
	it("keeps Send off for the held words with a space added", () => {
		expect(canSend(`${FORTY} `, FORTY)).toBe(false);
		expect(canSend(FORTY, `${FORTY} `)).toBe(false);
		expect(heldAgain(` ${FORTY}\n`, FORTY)).toBe(true);
	});
});

describe("sentShown", () => {
	const sent = (patch: Partial<SentLetter>): SentLetter => ({
		id: "s",
		line: "Hello",
		seen: true,
		status: "received",
		...patch,
	});
	it("holds a new status as waiting until the screen is in front", () => {
		expect(sentShown(sent({ seen: false }), false)).toBe("waiting");
		expect(sentShown(sent({ seen: false }), true)).toBe("received");
	});
});

describe("writing: after the check answers (W5)", () => {
	const M = LETTER_MOTION;

	it("rests the letter and raises the care sheet", () => {
		expect(afterAnswer({ next: "care" }, false, M)).toMatchObject({
			announce: null,
			next: { care: true, ms: M.risk.sheetAtMs, stage: "rest" },
			stage: "rest",
		});
	});
});

describe("draftAfter (W5, W6)", () => {
	it("clears a passed letter's draft", () => {
		expect(draftAfter({ next: "rise" }, FORTY, FORTY)).toEqual({ clear: true });
		expect(draftAfter({ next: "rise" }, ` ${FORTY}`, `${FORTY} `)).toEqual({
			clear: true,
		});
	});
	it("leaves a draft that changed since it was sent (a late pass)", () => {
		expect(draftAfter({ next: "rise" }, FORTY, `${FORTY} more`)).toBeNull();
	});
	it("keeps everything after a fixable line, care, a limit, or a failed send", () => {
		expect(
			draftAfter({ held: false, line: "Fix.", next: "back" }, FORTY, FORTY)
		).toBeNull();
		expect(draftAfter({ next: "care" }, FORTY, FORTY)).toBeNull();
		expect(
			draftAfter({ next: "limit", reason: "three" }, FORTY, FORTY)
		).toBeNull();
		expect(draftAfter(null, FORTY, FORTY)).toBeNull();
	});
});

describe("lateMoves", () => {
	it("rests the letter and raises care for an at-risk answer a reopened Write missed", () => {
		expect(lateMoves(answerOf({ kind: "risk" }))).toEqual({
			announce: null,
			care: true,
			line: null,
			stage: "rest",
		});
	});
});
