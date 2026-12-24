import { describe, expect, it } from "vitest";
import { parseSetting, settingKey, writeSetting } from "./app-lock-setting";

const SAFE_KEY = /^[\w.-]+$/;

describe("the stored app lock setting", () => {
	it("reads back what was written", () => {
		const on = { enabled: true, timeoutMs: 300_000 };
		expect(parseSetting(writeSetting(on))).toEqual(on);
	});

	it("throws on anything unreadable, so it never reads as off", () => {
		for (const raw of ["", "nope", "null", "{}", '{"enabled":"yes"}']) {
			expect(() => parseSetting(raw)).toThrow();
		}
	});

	it("is kept per account, under a key SecureStore accepts", () => {
		expect(settingKey("user_2abc")).toBe("xolace.app-lock.user_2abc");
		expect(settingKey("user_a")).not.toBe(settingKey("user_b"));
		expect(settingKey("odd id/1")).toMatch(SAFE_KEY);
	});
});
