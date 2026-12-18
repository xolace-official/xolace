import { describe, expect, it } from "vitest";
import {
	DEFAULT_TIMEOUT_MS,
	LOCK_TIMEOUTS,
	parseSetting,
	settingKey,
	writeSetting,
} from "./app-lock-setting";

const SAFE_KEY = /^[\w.-]+$/;

describe("the stored app lock setting", () => {
	it("is off when it was never set", () => {
		expect(parseSetting(null)).toEqual({
			enabled: false,
			timeoutMs: DEFAULT_TIMEOUT_MS,
		});
	});

	it("reads back what was written", () => {
		const on = { enabled: true, timeoutMs: 300_000 };
		expect(parseSetting(writeSetting(on))).toEqual(on);
	});

	it("takes the default timeout when none was kept", () => {
		expect(parseSetting('{"enabled":true}')).toEqual({
			enabled: true,
			timeoutMs: DEFAULT_TIMEOUT_MS,
		});
	});

	it("throws on anything unreadable, so it never reads as off", () => {
		for (const raw of ["", "nope", "null", "{}", '{"enabled":"yes"}']) {
			expect(() => parseSetting(raw)).toThrow();
		}
	});

	it("offers exactly the five timeouts, and a minute by default", () => {
		expect(LOCK_TIMEOUTS).toEqual([
			{ id: "immediately", ms: 0 },
			{ id: "1_minute", ms: 60_000 },
			{ id: "5_minutes", ms: 300_000 },
			{ id: "15_minutes", ms: 900_000 },
			{ id: "1_hour", ms: 3_600_000 },
		]);
		expect(DEFAULT_TIMEOUT_MS).toBe(60_000);
	});

	it("reads each timeout back, Immediately included", () => {
		for (const { ms } of LOCK_TIMEOUTS) {
			const on = { enabled: true, timeoutMs: ms };
			expect(parseSetting(writeSetting(on))).toEqual(on);
		}
	});

	it("takes the default for a stored timeout that isn't one of the five", () => {
		for (const raw of [
			'{"enabled":true,"timeoutMs":-1}',
			'{"enabled":true,"timeoutMs":120000}',
			'{"enabled":true,"timeoutMs":"0"}',
		]) {
			expect(parseSetting(raw).timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
		}
	});

	it("is kept per account, under a key SecureStore accepts", () => {
		expect(settingKey("user_2abc")).toBe("xolace.app-lock.user_2abc");
		expect(settingKey("user_a")).not.toBe(settingKey("user_b"));
		expect(settingKey("odd id/1")).toMatch(SAFE_KEY);
	});
});
