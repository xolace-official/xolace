import { describe, expect, test } from "bun:test";
import { readIssuer } from "./config";

describe("readConfig", () => {
	test("readIssuer needs only the issuer, so logout works without the rest", () => {
		expect(
			readIssuer({ XOLACE_CLERK_ISSUER: "https://x.clerk.accounts.dev/" })
		).toBe("https://x.clerk.accounts.dev");
		expect(() => readIssuer({})).toThrow("Missing XOLACE_CLERK_ISSUER");
	});
});
