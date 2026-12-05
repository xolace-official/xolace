import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	enterComposer,
	firstShort,
	leaveComposer,
	restartVisit,
	visitStarted,
} from "./composer-visit";

const recorder = () => ({ capture: vi.fn() });
let posthog = recorder();
const events = () => posthog.capture.mock.calls;

beforeEach(() => {
	posthog = recorder();
	// Module state: close whatever the last test left open.
	leaveComposer(recorder(), false);
	leaveComposer(recorder(), false);
});

describe("a visit to the composer (#1011)", () => {
	it("is opened, then left with or without words", () => {
		enterComposer(posthog, "make_tab");
		leaveComposer(posthog, true);
		expect(events()).toEqual([
			["piece_composer_opened", { entry: "make_tab" }],
			["piece_composer_left", { had_words: true }],
		]);
	});

	it("isn't left when a piece started from it", () => {
		enterComposer(posthog, "kindling");
		visitStarted();
		leaveComposer(posthog, false);
		expect(events()).toEqual([
			["piece_composer_opened", { entry: "kindling" }],
		]);
	});

	it("takes Make again's entry when that opens the composer", () => {
		restartVisit(posthog, "make_again");
		expect(events()).toEqual([]);
		enterComposer(posthog, "make_tab");
		expect(events()).toEqual([
			["piece_composer_opened", { entry: "make_again" }],
		]);
	});

	it("starts afresh in place for words put back while it's open", () => {
		enterComposer(posthog, "make_tab");
		visitStarted();
		restartVisit(posthog, "use_these_words");
		leaveComposer(posthog, true);
		expect(events()).toEqual([
			["piece_composer_opened", { entry: "make_tab" }],
			["piece_composer_opened", { entry: "use_these_words" }],
			["piece_composer_left", { had_words: true }],
		]);
	});

	it("is short of credits once, with its entry", () => {
		enterComposer(posthog, "kindling");
		expect(firstShort()).toBe("kindling");
		expect(firstShort()).toBeNull();
		leaveComposer(posthog, false);
		expect(firstShort()).toBeNull();
		enterComposer(posthog, "make_tab");
		expect(firstShort()).toBe("make_tab");
	});
});
