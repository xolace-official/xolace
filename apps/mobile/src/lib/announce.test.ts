import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SRC } from "@/features/import-graph";
import {
	announce,
	announceAboveLock,
	announceAfterHelp,
	holdForHelp,
	quietAnnouncements,
} from "./announce";
import { noteSignedIn } from "./signed-in";

const TEST_FILE = /\.test\.tsx?$/;
const TS_FILE = /\.tsx?$/;
const ANNOUNCE_FOR_ACCESSIBILITY = /\.announceForAccessibility/;
const ANNOUNCE_ABOVE_LOCK = /announceAboveLock/;

const spoken = vi.hoisted(() => ({ plain: vi.fn(), queued: vi.fn() }));

vi.mock("react-native", () => ({
	AccessibilityInfo: {
		announceForAccessibility: spoken.plain,
		announceForAccessibilityWithOptions: spoken.queued,
	},
}));

afterEach(() => {
	quietAnnouncements(false);
	vi.clearAllMocks();
});

describe("announce", () => {
	it("drops what's said while quiet (the app lock is up), and speaks again after", () => {
		quietAnnouncements(true);
		announce("Sam: I hear you");
		announce("Back online", { queue: true });
		quietAnnouncements(false);
		expect(spoken.plain).not.toHaveBeenCalled();
		expect(spoken.queued).not.toHaveBeenCalled();
		announce("Unlocked");
		expect(spoken.plain).toHaveBeenCalledTimes(1);
		expect(spoken.plain).toHaveBeenCalledWith("Unlocked");
	});

	it("is the only caller of AccessibilityInfo's announcements, so the lock can quiet them all", () => {
		const callers = fs
			.readdirSync(SRC, { encoding: "utf8", recursive: true })
			.filter((file) => TS_FILE.test(file) && !TEST_FILE.test(file))
			.filter((file) =>
				ANNOUNCE_FOR_ACCESSIBILITY.test(
					fs.readFileSync(path.join(SRC, file), "utf8")
				)
			);
		expect(callers).toEqual([path.join("lib", "announce.ts")]);
	});

	it("still speaks for crisis help drawn above the lock, the one thing on screen then", () => {
		quietAnnouncements(true);
		announceAboveLock("Unable to open dialer. Please dial manually.");
		expect(spoken.plain).toHaveBeenCalledWith(
			"Unable to open dialer. Please dial manually."
		);
	});

	it("lets only crisis help's data hook speak above the lock", () => {
		const callers = fs
			.readdirSync(SRC, { encoding: "utf8", recursive: true })
			.filter((file) => TS_FILE.test(file) && !TEST_FILE.test(file))
			.filter((file) => file !== path.join("lib", "announce.ts"))
			.filter((file) =>
				ANNOUNCE_ABOVE_LOCK.test(fs.readFileSync(path.join(SRC, file), "utf8"))
			);
		expect(callers).toEqual([
			path.join("features", "care", "help", "use-help.ts"),
		]);
	});
});

describe("announceAfterHelp", () => {
	/** Long after Help has closed. */
	const later = () => vi.advanceTimersByTime(10_000);
	const everySaid = () => [
		...spoken.plain.mock.calls,
		...spoken.queued.mock.calls,
	];
	beforeEach(() => {
		vi.useFakeTimers();
		noteSignedIn("user_1");
	});
	afterEach(() => {
		later();
		vi.useRealTimers();
	});

	it("speaks at once with no help open", () => {
		announceAfterHelp("Not sent.");
		expect(everySaid()).toEqual([["Not sent."]]);
	});

	it("waits for as long as help is open, then says it all once and in one go", () => {
		const close = holdForHelp();
		announceAfterHelp("Not sent. You can't write here.");
		announceAfterHelp("Couldn't save that");
		announceAfterHelp("Not sent. Too long.");
		later();
		expect(everySaid()).toEqual([]);
		close();
		// Not into the screen reader's own move to what was beneath.
		vi.advanceTimersByTime(500);
		expect(everySaid()).toEqual([]);
		later();
		later();
		expect(everySaid()).toEqual([
			[
				"Not sent. You can't write here. Couldn't save that. Not sent. Too long.",
				{ queue: true },
			],
		]);
	});

	it("takes in what the screen beneath says as they come back, so neither cuts the other off", () => {
		const close = holdForHelp();
		announceAfterHelp("Not sent.");
		close();
		announce("This chat has ended.", { queue: true });
		later();
		expect(everySaid()).toEqual([
			["Not sent. This chat has ended.", { queue: true }],
		]);
	});

	it("waits on when help opens again before it was said, and while another is open", () => {
		const first = holdForHelp();
		announceAfterHelp("Not sent.");
		first();
		const second = holdForHelp();
		const third = holdForHelp();
		later();
		second();
		later();
		expect(everySaid()).toEqual([]);
		third();
		later();
		expect(everySaid()).toEqual([["Not sent.", { queue: true }]]);
	});

	it("isn't lost to an app lock that comes before it was said", () => {
		const close = holdForHelp();
		announceAfterHelp("Not sent.");
		close();
		quietAnnouncements(true);
		later();
		expect(everySaid()).toEqual([]);
		quietAnnouncements(false);
		later();
		expect(everySaid()).toEqual([["Not sent.", { queue: true }]]);
	});

	it("is never said to whoever signs in next", () => {
		const close = holdForHelp();
		announceAfterHelp("Not sent.");
		noteSignedIn("user_2");
		announceAfterHelp("Couldn't save that.");
		close();
		later();
		expect(everySaid()).toEqual([["Couldn't save that.", { queue: true }]]);
	});
});
