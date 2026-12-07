import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
	isLate,
	isLow,
	phaseOf,
	resourceUrl,
	streams,
	type TalkStatus,
	talkErrorMessage,
} from "./talk-model";
import type { Turn } from "./use-thread";

const idle: TalkStatus = {
	connected: false,
	presence: "Connecting…",
	started: false,
	wasLive: false,
};

describe("phaseOf", () => {
	it("is the start screen until Start is pressed", () => {
		expect(phaseOf(idle, false)).toBe("start");
	});

	it("connects once Start is pressed, then talks", () => {
		expect(phaseOf({ ...idle, started: true }, false)).toBe("connecting");
		expect(
			phaseOf(
				{ ...idle, connected: true, presence: "Listening", started: true },
				false
			)
		).toBe("talk");
	});

	it("goes straight in when Say more reopened the talk", () => {
		expect(phaseOf(idle, true)).toBe("connecting");
	});

	it("comes back to the start screen when a reopened talk can't start", () => {
		expect(phaseOf({ ...idle, error: "Talk time resets Monday" }, true)).toBe(
			"start"
		);
	});

	it("is ending once the talk is ending, even with the line still up", () => {
		expect(
			phaseOf(
				{ connected: true, presence: "Ending…", started: true, wasLive: true },
				false
			)
		).toBe("ending");
	});
});

describe("talk time (credits, #967)", () => {
	it("is low only under the 2-minute minimum, never while unknown", () => {
		expect(isLow(119)).toBe(true);
		expect(isLow(120)).toBe(false);
		expect(isLow(undefined)).toBe(false);
	});
});

describe("the clock", () => {
	it("shows only from the wrap-up cue", () => {
		expect(isLate(121, 120)).toBe(false);
		expect(isLate(120, 120)).toBe(true);
		expect(isLate(null, 120)).toBe(false);
	});
});

const turn = (t: Partial<Turn>): Turn => ({
	id: 0,
	speaker: "companion",
	text: "Hi.",
	via: "voice",
	...t,
});

describe("turns", () => {
	it("streams speech, not typed lines or a reopened thread", () => {
		expect(streams(turn({ live: true }))).toBe(true);
		expect(streams(turn({ live: false }))).toBe(false);
		expect(streams(turn({ speaker: "person" }))).toBe(true);
		expect(streams(turn({ speaker: "person", via: "text" }))).toBe(false);
	});
});

describe("resourceUrl", () => {
	const resource = {
		label: "Line",
		priority: 1,
		source: "crisis_line",
		value: "112",
	} as const;

	it("calls a number, opens a page, writes a mail", () => {
		expect(resourceUrl({ ...resource, type: "phone" })).toBe("tel:112");
		expect(
			resourceUrl({ ...resource, type: "url", value: "https://x.org" })
		).toBe("https://x.org");
		expect(resourceUrl({ ...resource, type: "email", value: "a@b.c" })).toBe(
			"mailto:a@b.c"
		);
	});

	it("only shows a text line", () => {
		expect(resourceUrl({ ...resource, type: "text" })).toBeNull();
	});
});

describe("talkErrorMessage", () => {
	const FALLBACK = "The talk couldn't start. Try again in a moment.";

	it("never shows production's scrubbed message", () => {
		expect(
			talkErrorMessage(
				new Error(
					"[CONVEX A(talk/live:start)] [Request ID: abc123] Server Error"
				),
				FALLBACK
			)
		).toBe(FALLBACK);
		expect(
			talkErrorMessage(new ConvexError({ code: "plus_required" }), FALLBACK)
		).toBe(FALLBACK);
		expect(talkErrorMessage("offline", FALLBACK)).toBe(FALLBACK);
	});
});
