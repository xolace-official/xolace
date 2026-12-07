import { describe, expect, it } from "vitest";
import { clerkRetryDelay } from "./clerk-retry";

const FAILED = {
	cantReachXolace: false,
	failed: true,
	readingHelp: false,
	retries: 0,
};

describe("clerkRetryDelay", () => {
	it("never retries a Clerk that loaded or is still loading", () => {
		expect(clerkRetryDelay({ ...FAILED, failed: false })).toBeNull();
	});

	it("waits for Xolace to be reachable again before retrying", () => {
		expect(clerkRetryDelay({ ...FAILED, cantReachXolace: true })).toBeNull();
	});

	it("doesn't restart the app under someone reading crisis resources", () => {
		expect(clerkRetryDelay({ ...FAILED, readingHelp: true })).toBeNull();
	});
});
