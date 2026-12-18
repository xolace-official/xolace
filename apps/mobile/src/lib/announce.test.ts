import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SRC } from "@/features/import-graph";
import { announce, announceAboveLock, quietAnnouncements } from "./announce";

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
	it("speaks now, or after what's being read when queued", () => {
		announce("Saved");
		announce("Back online", { queue: true });
		expect(spoken.plain).toHaveBeenCalledWith("Saved");
		expect(spoken.queued).toHaveBeenCalledWith("Back online", {
			queue: true,
		});
	});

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
