import { describe, expect, it } from "vitest";
import { clerkRetryDelay } from "./clerk-retry";

const FAILED = {
	cantReachXolace: false,
	failed: true,
	readingHelp: false,
	readingUpdateHelp: false,
	retries: 0,
};

describe("clerkRetryDelay", () => {
	it("doesn't restart the app under someone reading crisis resources", () => {
		expect(clerkRetryDelay({ ...FAILED, readingHelp: true })).toBeNull();
	});

	it("doesn't restart the app under crisis lines opened from the update screen", () => {
		expect(clerkRetryDelay({ ...FAILED, readingUpdateHelp: true })).toBeNull();
	});
});
